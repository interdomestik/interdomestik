import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import { wp12RoutineIdentities } from '../release-foreign-owner-admissions';
import { runSequentially } from '../release-sponsor-sequence';
import { executor, refuse, seal } from './contract';

export type Table = { schema: string; name: string; oid: string };
export type Root = {
  classid: string;
  oid: string;
  kind: 'r' | 'v' | 'S' | 'e' | 'f' | 'n';
  schema: 'public' | 'drizzle';
  name: string;
  args: string;
  identity: string;
  owner: string;
};

export async function readResetTables(sql: Session) {
  const rows = await sql<(Table & { regular: boolean })[]>`
    SELECT n.nspname AS schema, c.relname AS name, c.oid::text,
      c.relkind = 'r' AND c.relpersistence = 'p' AND NOT c.relispartition
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_inherits i
          WHERE c.oid IN (i.inhrelid,i.inhparent)) AS regular
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE (n.nspname = 'public' AND c.relkind IN ('r','p','f'))
      OR (n.nspname,c.relname) IN (('drizzle','__drizzle_migrations'),
        ('auth','users'),('storage','objects'))
    ORDER BY n.nspname COLLATE "C", c.relname COLLATE "C"`;
  if (rows.some(row => !row.regular) || rows.filter(row => row.schema !== 'public').length !== 3)
    refuse('CATALOG_DRIFT');
  return rows;
}

export async function lockResetTables(sql: Session, approvedSeal: string) {
  const before = await readResetTables(sql);
  if (seal(before) !== approvedSeal) refuse('CATALOG_DRIFT');
  try {
    await runSequentially(before, async row => {
      await sql`LOCK TABLE ONLY ${sql(row.schema)}.${sql(row.name)} IN ACCESS EXCLUSIVE MODE NOWAIT`;
    });
  } catch {
    refuse('LOCK_REFUSED');
  }
  const after = await readResetTables(sql);
  if (seal(after) !== approvedSeal) refuse('CATALOG_DRIFT');
  return after;
}

export async function readResetRoots(sql: Session) {
  const roots = await sql<Root[]>`
    WITH ns AS (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = 'public')
    SELECT 'pg_catalog.pg_class'::regclass::oid::text AS classid, c.oid::text,
      c.relkind::text AS kind,'public' AS schema,c.relname AS name,'' AS args,'' AS identity,
      pg_catalog.pg_get_userbyid(c.relowner) AS owner
    FROM pg_catalog.pg_class c JOIN ns ON ns.oid = c.relnamespace
    WHERE c.relkind = 'r' OR (c.relkind = 'v' AND c.relname = 'tenant_entity_boundaries')
      OR (c.relkind = 'S' AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.classid = 'pg_catalog.pg_class'::regclass AND d.objid = c.oid
          AND d.deptype IN ('a','i') AND d.refclassid = d.classid))
    UNION ALL
    SELECT 'pg_catalog.pg_type'::regclass::oid::text,t.oid::text,t.typtype::text,'public',t.typname,'','',
      pg_catalog.pg_get_userbyid(t.typowner)
    FROM pg_catalog.pg_type t JOIN ns ON ns.oid = t.typnamespace WHERE t.typtype = 'e'
    UNION ALL
    SELECT 'pg_catalog.pg_proc'::regclass::oid::text,p.oid::text,p.prokind::text,'public',p.proname,
      pg_catalog.oidvectortypes(p.proargtypes),pg_catalog.pg_get_function_identity_arguments(p.oid),
      pg_catalog.pg_get_userbyid(p.proowner)
    FROM pg_catalog.pg_proc p JOIN ns ON ns.oid = p.pronamespace
    UNION ALL
    SELECT 'pg_catalog.pg_class'::regclass::oid::text,c.oid::text,'r','drizzle',c.relname,'','',
      pg_catalog.pg_get_userbyid(c.relowner)
    FROM pg_catalog.pg_class c WHERE c.oid = pg_catalog.to_regclass('drizzle.__drizzle_migrations')
    UNION ALL
    SELECT 'pg_catalog.pg_namespace'::regclass::oid::text,n.oid::text,'n','drizzle',n.nspname,'','',
      pg_catalog.pg_get_userbyid(n.nspowner)
    FROM pg_catalog.pg_namespace n WHERE n.nspname = 'drizzle'
    ORDER BY kind,name,args`;
  return roots;
}

export function requireReviewedOwners(roots: readonly Root[]) {
  const privateRoutines = roots.filter(root => root.owner !== executor);
  if (
    privateRoutines.length !== wp12RoutineIdentities.length ||
    roots.some(root => !['r', 'v', 'S', 'e', 'f', 'n'].includes(root.kind))
  )
    refuse('AUTHORITY_REFUSED');
  for (const identity of wp12RoutineIdentities) {
    if (
      !privateRoutines.some(
        root =>
          root.kind === 'f' &&
          root.name === identity.routine &&
          root.owner === identity.owner &&
          root.args === identity.args.replace('int4', 'integer')
      )
    )
      refuse('AUTHORITY_REFUSED');
  }
}
