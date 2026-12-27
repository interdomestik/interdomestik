-- Release readiness: the settings of one database, as one JSON document (docs/engineering/DB-BASELINE.md, Q1 to Q9).
-- The project is the mark that the owner set once in this database (docs/release/readiness-check.md, part 1).
-- One SELECT. It changes nothing and returns no row content, no address and no password.
-- Run it as the owner role of the target, for example in the provider's SQL editor, and save the one result cell as a file:
--   node scripts/release-readiness/check-target.mjs --settings <file>
with word(app_schema, everyone) as (
  -- One word, two meanings: the schema of the application, and the name for every role.
  select 'public'::text, 'public'::text
),
api_role as (
  select oid, rolname from pg_roles where rolname in ('anon', 'authenticated', 'service_role')
),
public_relation as (
  select c.oid, c.relname, c.relkind, c.relrowsecurity, c.reloptions
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = (select app_schema from word) and c.relkind in ('r', 'p', 'v', 'm', 'f')
),
own_function as (
  select p.oid, n.nspname || '.' || p.proname as name, p.prosecdef, p.proacl, p.proowner
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ((select app_schema from word), 'private')
    and not exists (
      select from pg_depend d where d.objid = p.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e'
    )
),
runtime_role as (
  select * from pg_roles where rolname = 'interdomestik_runtime_rls'
),
optional_count(name, relation, statement) as (
  values
    ('migrations', 'drizzle.__drizzle_migrations', 'select count(*) as n from drizzle.__drizzle_migrations'),
    ('newestMigration', 'drizzle.__drizzle_migrations', 'select max(created_at) as n from drizzle.__drizzle_migrations'),
    ('users', 'public.user', 'select count(*) as n from public."user"'),
    ('testUsers', 'public.user',
      'select count(*) as n from public."user" where email ~* ''(@|\.)(example\.(com|org|net|test|invalid)|test|invalid|localhost)$'' '),
    ('providerUsers', 'auth.users', 'select count(*) as n from auth.users'),
    ('storagePolicies', 'storage.objects',
      'select count(*) as n from pg_policies where schemaname = ''storage'' and tablename = ''objects''')
),
measured as (
  select o.name,
    case when to_regclass(o.relation) is null then null
      else (xpath('//*[local-name()="n"]/text()', query_to_xml(o.statement, false, false, '')))[1]::text end as value
  from optional_count o
)
select jsonb_build_object(
  'kind', 'target-settings',
  'version', 1,
  'project', (
    select substring(shobj_description(d.oid, 'pg_database') from '^interdomestik project ([a-z]{20})$')
    from pg_database d where d.datname = current_database()),
  'readAt', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'reader', jsonb_build_object(
    'seesEveryRow', (select rolsuper or rolbypassrls from pg_roles where rolname = current_user)
  ),
  'server', (
    select jsonb_object_agg(name, setting) from pg_settings
    where name in ('server_version_num', 'max_connections', 'ssl')
  ),
  'apiRoles', coalesce((
    select jsonb_agg(jsonb_build_object(
      'role', a.rolname,
      'schemaUsage', has_schema_privilege(a.oid, (select app_schema from word), 'usage'),
      'relations', (select count(*) from public_relation r
        where has_table_privilege(a.oid, r.oid, 'select, insert, update, delete, truncate, references, trigger')
          or has_any_column_privilege(a.oid, r.oid, 'select, insert, update, references')),
      'functions', (select count(*) from own_function f where has_function_privilege(a.oid, f.oid, 'execute'))
    ) order by a.rolname) from api_role a), '[]'),
  'defaultGrants', coalesce((
    select jsonb_agg(distinct jsonb_build_object(
      'owner', d.defaclrole::regrole::text, 'type', d.defaclobjtype,
      'grantee', case when g.grantee = 0 then (select everyone from word) else g.grantee::regrole::text end))
    from pg_default_acl d cross join lateral aclexplode(d.defaclacl) g
    left join pg_namespace n on n.oid = d.defaclnamespace
    where (d.defaclnamespace = 0 or n.nspname = (select app_schema from word))
      and (g.grantee = 0 or g.grantee in (select oid from api_role))), '[]'),
  'definerFunctionsOpenToApi', coalesce((
    select jsonb_agg(f.name order by f.name) from own_function f
    where f.prosecdef and (
      exists (select from api_role a where has_function_privilege(a.oid, f.oid, 'execute'))
      or exists (select from aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) g where g.grantee = 0)
    )), '[]'),
  'runtimeRole', (
    select jsonb_build_object(
      'login', r.rolcanlogin, 'superuser', r.rolsuper, 'bypassRls', r.rolbypassrls,
      'createRole', r.rolcreaterole, 'createDatabase', r.rolcreatedb, 'replication', r.rolreplication,
      'settings', coalesce(to_jsonb(r.rolconfig), '[]'),
      'memberOf', coalesce((select jsonb_agg(m.roleid::regrole::text order by 1)
        from pg_auth_members m where m.member = r.oid), '[]'),
      'owns', (select count(*) from pg_shdepend s where s.refobjid = r.oid
        and s.refclassid = 'pg_authid'::regclass and s.deptype = 'o')
    ) from runtime_role r),
  'testRoles', coalesce((
    select jsonb_agg(rolname order by rolname) from pg_roles
    where rolname ~ '(^|_)(test|e2e|fixture|scratch)(_|$)'), '[]'),
  'tablesWithoutRowSecurity', coalesce((
    select jsonb_agg(r.relname order by r.relname) from public_relation r
    where r.relkind in ('r', 'p') and (not r.relrowsecurity
      or not exists (select from pg_policy p where p.polrelid = r.oid))), '[]'),
  'policiesToReview', coalesce((
    select jsonb_agg(p.tablename || ': ' || p.policyname order by p.tablename, p.policyname) from pg_policies p
    where p.schemaname = (select app_schema from word) and p.permissive = 'PERMISSIVE'
      -- Policies for the closed, no-login command owners bind neither the application nor the API roles.
      and p.roles && array[(select everyone from word), 'anon', 'authenticated', 'interdomestik_runtime_rls']::name[] and (
      (p.cmd <> 'INSERT' and coalesce(p.qual, 'true') !~ 'current_setting\(''app\.'
        and coalesce(p.qual, 'true') <> 'false')
      or (p.cmd in ('INSERT', 'UPDATE', 'ALL') and coalesce(p.with_check, p.qual, 'true') !~ 'current_setting\(''app\.'
        and coalesce(p.with_check, p.qual, 'true') <> 'false'))), '[]'),
  'viewsWithOwnerRights', coalesce((
    select jsonb_agg(r.relname order by r.relname) from public_relation r
    where r.relkind in ('v', 'm') and coalesce(r.reloptions::text, '') !~ 'security_invoker=(true|on|1)'), '[]'),
  'tenantDefaults', coalesce((
    select jsonb_agg(r.relname order by r.relname) from public_relation r
    join pg_attribute a on a.attrelid = r.oid
    where a.attname = 'tenant_id' and a.atthasdef and not a.attisdropped), '[]'),
  'activeTenants', case when to_regclass('public.tenants') is null then null else (
    select coalesce(jsonb_agg(id::text), '[]') from unnest(xpath('//*[local-name()="id"]/text()',
      query_to_xml('select id from public.tenants where is_active order by id', false, false, ''))) id) end,
  'buckets', case when to_regclass('storage.buckets') is null then null else (
    select coalesce(jsonb_agg(bucket::text), '[]') from unnest(xpath('//*[local-name()="b"]/text()',
      query_to_xml('select id || '' '' || public || '' '' || coalesce(file_size_limit, 0) as b from storage.buckets order by id',
        false, false, ''))) bucket) end,
  'counts', (select jsonb_object_agg(name, value::numeric) from measured)
) as target_settings;
