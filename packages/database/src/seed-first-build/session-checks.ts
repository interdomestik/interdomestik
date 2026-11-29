import { sql } from 'drizzle-orm';
import type { BaselineMiss } from './codes';
import type { SeedTransaction } from './index';

export const publicRelations = sql`
  select c.* from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
`;

export const publicTableInheritance = sql`
  select parent_schema.nspname as parent_schema, parent.relname as parent_name,
    child_schema.nspname as child_schema, child.relname as child_name, child.relkind as child_kind
  from pg_catalog.pg_inherits i
  join pg_catalog.pg_class parent on parent.oid = i.inhparent
  join pg_catalog.pg_namespace parent_schema on parent_schema.oid = parent.relnamespace
  join pg_catalog.pg_class child on child.oid = i.inhrelid
  join pg_catalog.pg_namespace child_schema on child_schema.oid = child.relnamespace
  where exists (
    select 1 from relations r where r.oid in (i.inhparent, i.inhrelid)
      and r.relkind in ('r', 'p', 'f')
  )
`;

export async function checkWriterSession(tx: SeedTransaction): Promise<BaselineMiss | undefined> {
  // Pin relation resolution before checking the session or probing any data.
  await tx.execute(sql`set local search_path = public`);
  if (!(await writerSeesAllRows(tx))) return 'role-cannot-see-all-rows';

  await tx.execute(sql`set local synchronous_commit = on`);
  const [row] = await tx.execute<{
    matches: boolean;
    origin: boolean;
    synchronous: boolean;
    local_relations: boolean;
  }>(sql`
    with relations as (${publicRelations})
    select pg_catalog.current_setting('session_replication_role') = 'origin' as origin,
      pg_catalog.current_setting('synchronous_commit') = 'on' as synchronous,
      pg_catalog.current_schemas(false) = array['public']::name[]
      and pg_catalog.pg_my_temp_schema() = 0
      and not exists (
        select 1 from relations r where
          pg_catalog.to_regclass(pg_catalog.quote_ident(r.relname)) is distinct from r.oid::regclass
      ) as matches,
      (select count(*) = 4 from relations r
        where r.relname in ('seed_meta', 'user', 'tenants', 'claim_counters') and r.relkind = 'r'
          and not r.relisshared and not r.relispartition
      ) and not exists (select 1 from relations where relkind = 'f')
        and not exists (${publicTableInheritance}) as local_relations
  `);
  if (row?.origin !== true) return 'replication-role-differs';
  if (row.matches !== true) return 'search-path-differs';
  if (row.local_relations !== true) return 'schema-differs';
  if (row.synchronous !== true) return 'inventory-failed';
  await tx.execute(sql`set local time zone 'UTC'`);
}

async function writerSeesAllRows(tx: SeedTransaction) {
  const [role] = await tx.execute<{ sees_all: boolean }>(sql`
    select rolsuper or rolbypassrls as sees_all
    from pg_catalog.pg_roles where rolname = current_user
  `);
  return role?.sees_all === true;
}

export async function readFirstBuildRelationInventory(tx: SeedTransaction) {
  return await tx.execute<{ relname: string; relkind: string }>(sql`
    select relname, relkind from (${publicRelations}) r order by relname collate "C"
  `);
}
