export async function grantE2eRuntimePrivileges(tx, role) {
  await tx`select public.interdomestik_apply_runtime_grants(${role})`;
}

// Reviewed platform objects (local Supabase) that expose no application rows, pinned by owning
// extension, name and definition hash: graphql's schema-version functions touch only their own
// sequence; the pg_stat_statements views read only statement statistics. Any other extension
// member, or a changed definition, is scanned like every other object.
const REVIEWED_EXTENSION_OBJECTS = [
  'pg_graphql:graphql.get_schema_version:6466cb87659190ca13d1e4c27e7433f5',
  'pg_graphql:graphql.increment_schema_version:c3e3051da5fe4d96d1ba4f615432e54a',
  'pg_stat_statements:extensions.pg_stat_statements:661b00d2ddc8ad2a8196b0327b2f07da',
  'pg_stat_statements:extensions.pg_stat_statements_info:8f5de7048de1fca9f5a545d88d7c3968',
];

// Every relation or function the role can reach outside row security. Schema USAGE is not a
// boundary: an invoker view or function can reach objects in schemas the role cannot name.
export async function findRowSecurityBypasses(sql, role) {
  const relations = await sql`
    select n.nspname || '.' || c.relname as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_toast'
      and not exists (select 1 from pg_depend d join pg_extension e on e.oid = d.refobjid
        where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e'
          and case when c.relkind = 'v' then e.extname || ':' || n.nspname || '.' || c.relname
            || ':' || md5(pg_get_viewdef(c.oid)) end = any(${REVIEWED_EXTENSION_OBJECTS}))
      and (
        (c.relkind in ('r', 'p') and not c.relrowsecurity and (n.nspname = 'public'
          or has_any_column_privilege(${role}, c.oid, 'INSERT, UPDATE')
          or has_table_privilege(${role}, c.oid, 'DELETE')
          or (has_any_column_privilege(${role}, c.oid, 'SELECT') and not (
            c.relkind = 'r' and (n.nspname, c.relname) in (
              ('runtime_attestation', 'backend_marker'), ('drizzle', '__drizzle_migrations')
            )
          ))))
        or (c.relkind in ('r', 'p', 'v', 'm', 'f') and (
          has_table_privilege(${role}, c.oid, 'TRUNCATE, TRIGGER')
          or has_any_column_privilege(${role}, c.oid, 'REFERENCES')))
        or (c.relkind = 'm' and has_any_column_privilege(${role}, c.oid, 'SELECT'))
        or (c.relkind in ('v', 'f')
          and (c.relkind = 'f' or not 'security_invoker=true' = any(coalesce(c.reloptions, '{}')))
          and (has_any_column_privilege(${role}, c.oid, 'SELECT, INSERT, UPDATE')
            or has_table_privilege(${role}, c.oid, 'DELETE'))))`;
  const functions = await sql`
    select n.nspname || '.' || p.proname as name
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prosecdef and n.nspname not in ('pg_catalog', 'information_schema')
      and not exists (select 1 from pg_depend d join pg_extension e on e.oid = d.refobjid
        where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
          and e.extname || ':' || n.nspname || '.' || p.proname || ':'
            || md5(pg_get_functiondef(p.oid)) = any(${REVIEWED_EXTENSION_OBJECTS}))
      and has_function_privilege(${role}, p.oid, 'EXECUTE')`;
  return [...relations, ...functions].map(row => row.name).sort((a, b) => a.localeCompare(b));
}
