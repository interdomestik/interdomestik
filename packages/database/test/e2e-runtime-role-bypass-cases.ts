// Each adversarial state must make provisioning fail closed; `undo` restores the baseline.
// `superuser` states can only be built by a superuser admin (CI postgres:16). An optional run on a
// non-superuser admin (local Supabase) skips them by name; a required run fails instead.
type BypassCase = {
  name: string;
  prepare?: string;
  setup: string;
  undo: string;
  message: RegExp;
  superuser?: true;
};

export function runtimeRoleBypassCases(role: string, database: string): BypassCase[] {
  return [
    {
      name: 'a public table without row security',
      setup: 'create table public.open_rows(id int)',
      undo: 'drop table public.open_rows',
      message: /bypass row security on: public\.open_rows/u,
    },
    {
      name: 'a definer-rights view granted to the role',
      setup: `create view public.owner_view as select * from t1; grant select on owner_view to ${role}`,
      undo: 'drop view public.owner_view',
      message: /Runtime grant target can bypass row security/u,
    },
    {
      name: 'a column grant on a definer-rights view to PUBLIC',
      setup:
        'create view public.owner_view as select * from t1; grant select (tenant_id) on owner_view to public',
      undo: 'drop view public.owner_view',
      message: /Runtime grant target can bypass row security/u,
    },
    {
      name: 'a definer-rights view granted only DELETE',
      setup: `create view public.owner_view as select * from t1; grant delete on owner_view to public`,
      undo: 'drop view public.owner_view',
      message: /Unexpected effective runtime (?:DELETE|UPDATE) on public\.owner_view/u,
    },
    {
      name: 'a column UPDATE grant on a definer-rights view',
      setup: `create view public.owner_view as select * from t1; grant update (tenant_id) on owner_view to public`,
      undo: 'drop view public.owner_view',
      message: /Unexpected effective runtime (?:DELETE|UPDATE) on public\.owner_view/u,
    },
    {
      name: 'a definer function in an unusable schema behind an invoker view',
      setup: `create schema hidden;
      create function hidden.peek() returns bigint language sql security definer as $$ select count(*) from public.t1 $$;
      create view public.peek_view with (security_invoker = true) as select hidden.peek();
      grant select on public.peek_view to ${role}`,
      undo: 'drop schema hidden cascade',
      message: /Runtime grant target can bypass row security/u,
    },
    {
      name: 'a table without row security in an unusable schema behind an invoker view',
      setup: `create schema hidden; create table hidden.raw(id int); grant select on hidden.raw to ${role};
      create view public.raw_view with (security_invoker = true) as select * from hidden.raw;
      grant select on public.raw_view to ${role}`,
      undo: 'drop schema hidden cascade',
      message: /bypass row security on: hidden\.raw/u,
    },
    {
      name: 'an extension member outside the reviewed objects',
      setup: 'create extension pg_stat_statements',
      undo: 'drop extension pg_stat_statements',
      message: /Runtime grant target can bypass row security/u,
    },
    {
      name: 'a table without row security added to a reviewed extension',
      // View definitions vary with the PostgreSQL build. Keep the unrelated stats views
      // unreachable so this case specifically exercises the unexpected table.
      setup: `create schema extensions; create extension pg_stat_statements schema extensions;
      revoke select on extensions.pg_stat_statements, extensions.pg_stat_statements_info from public;
      create table public.open_rows(id int);
      alter extension pg_stat_statements add table public.open_rows`,
      undo: 'drop extension pg_stat_statements; drop table if exists public.open_rows; drop schema extensions',
      message: /bypass row security on: .*public\.open_rows/u,
      superuser: true,
    },
    {
      name: 'a SECURITY DEFINER function added to a reviewed extension',
      prepare: `create schema extensions; create extension pg_stat_statements schema extensions;
      revoke select on extensions.pg_stat_statements, extensions.pg_stat_statements_info from public`,
      setup: `create function public.peek() returns bigint language sql security definer as $$ select count(*) from t1 $$;
      alter extension pg_stat_statements add function public.peek()`,
      undo: 'drop extension pg_stat_statements; drop schema extensions',
      message: /Runtime grant target can bypass row security on: public\.peek$/u,
      superuser: true,
    },
    {
      name: 'a materialized view',
      setup: `create materialized view public.snapshot as select * from t1; grant select on snapshot to public`,
      undo: 'drop materialized view public.snapshot',
      message: /Unexpected effective runtime SELECT on public\.snapshot/u,
    },
    {
      name: 'TRUNCATE on a protected table',
      setup: `grant truncate on t1 to public`,
      undo: `revoke truncate on t1 from public`,
      message: /Unexpected effective runtime (?:TRUNCATE|REFERENCES) on public\.t1/u,
    },
    {
      name: 'a column REFERENCES grant',
      setup: `grant references (id) on t1 to public`,
      undo: `revoke references (id) on t1 from public`,
      message: /Unexpected effective runtime (?:TRUNCATE|REFERENCES) on public\.t1/u,
    },
    {
      name: 'an executable SECURITY DEFINER function',
      setup:
        'create function public.peek() returns bigint language sql security definer as $$ select count(*) from t1 $$',
      undo: 'drop function public.peek()',
      message: /Runtime grant target can bypass row security/u,
    },
    {
      name: 'a role membership',
      setup: `grant pg_read_all_data to ${role}`,
      undo: `revoke pg_read_all_data from ${role}`,
      message: /unsafe role membership/u,
    },
    {
      name: 'ownership of a protected table',
      setup: `alter table t1 owner to ${role}`,
      undo: 'alter table t1 owner to current_user',
      message: /owns an object/u,
      superuser: true,
    },
    {
      name: 'BYPASSRLS set on the existing role',
      setup: `alter role ${role} bypassrls`,
      undo: `alter role ${role} nobypassrls`,
      message: /unsafe role attributes/u,
      superuser: true,
    },
    {
      name: 'a role-level tenant GUC',
      setup: `alter role ${role} set app.current_access_tenant_id = 'tenant_b'`,
      undo: `alter role ${role} reset all`,
      message: /Unsafe database or runtime role settings/u,
      superuser: true,
    },
    {
      name: 'a database-level tenant GUC',
      setup: `alter database ${database} set app.current_access_tenant_id = 'tenant_b'`,
      undo: `alter database ${database} reset all`,
      message: /Unsafe database or runtime role settings/u,
      superuser: true,
    },
    {
      name: 'CREATE on the public schema',
      setup: `grant create on schema public to ${role}`,
      undo: `revoke create on schema public from ${role}`,
      message: /can create objects/u,
    },
  ];
}
