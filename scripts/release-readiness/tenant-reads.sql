-- Release readiness: what the application's tenant login can read while no tenant is set. Counts only, no row content.
-- One SELECT. It changes nothing. Log in as interdomestik_runtime_rls itself (no SET ROLE from another login),
-- and save the one result cell as a file:
--   node scripts/release-readiness/check-target.mjs --tenant-reads <file>
with readable as (
  select c.relname, c.oid from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
    and has_any_column_privilege(current_user, c.oid, 'select')
),
counted as (
  select relname, (xpath('//*[local-name()="n"]/text()',
    query_to_xml(format('select count(*) as n from public.%I', relname), false, false, '')))[1]::text::bigint as visible
  from readable
)
select jsonb_build_object(
  'kind', 'tenant-reads',
  'version', 1,
  'project', (
    select substring(shobj_description(d.oid, 'pg_database') from '^interdomestik project ([a-z]{20})$')
    from pg_database d where d.datname = current_database()),
  'login', session_user,
  'actsAs', current_user,
  'tenant', nullif(current_setting('app.current_tenant_id', true), ''),
  'tables', (select count(*) from counted),
  'visible', coalesce((select jsonb_object_agg(relname, visible) from counted where visible > 0), '{}')
) as tenant_reads;
