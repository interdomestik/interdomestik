import type { MigrationExecutionSql } from './migration-execution-contracts';

export function refuse(code: string): never {
  throw new Error('STAGING_PG17_' + code);
}

export async function requireEmptyPlatformData(
  sql: MigrationExecutionSql,
  requireHostedPlatform: boolean
) {
  const [relations] = await sql<{ auth: string | null; storage: string | null }[]>`
    SELECT (SELECT c.relkind::text FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='auth' AND c.relname='users') AS auth,
      (SELECT c.relkind::text FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='storage' AND c.relname='objects') AS storage`;
  if (!relations) refuse('STATE_REFUSED');
  for (const kind of [relations.auth, relations.storage]) {
    if (kind === null && !requireHostedPlatform) continue;
    if (kind !== 'r' && kind !== 'p') refuse('STATE_REFUSED');
  }
  if (relations?.auth) {
    const [row] = await sql<
      { present: boolean }[]
    >`SELECT EXISTS (SELECT 1 FROM auth.users) AS present`;
    if (row?.present !== false) refuse('STATE_REFUSED');
  }
  if (relations?.storage) {
    const [row] = await sql<{ present: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM storage.objects) AS present`;
    if (row?.present !== false) refuse('STATE_REFUSED');
  }
}

export async function requireFreshPublic(
  sql: MigrationExecutionSql,
  requireHostedPlatform: boolean
) {
  const [state] = await sql<{ empty: boolean; runtime: boolean; owner: boolean; acl: boolean }[]>`
    SELECT NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace
        WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_operator o JOIN pg_catalog.pg_namespace n ON n.oid=o.oprnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_collation o JOIN pg_catalog.pg_namespace n ON n.oid=o.collnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_conversion o JOIN pg_catalog.pg_namespace n ON n.oid=o.connamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_opclass o JOIN pg_catalog.pg_namespace n ON n.oid=o.opcnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_opfamily o JOIN pg_catalog.pg_namespace n ON n.oid=o.opfnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_statistic_ext o JOIN pg_catalog.pg_namespace n ON n.oid=o.stxnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_ts_config o JOIN pg_catalog.pg_namespace n ON n.oid=o.cfgnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_ts_dict o JOIN pg_catalog.pg_namespace n ON n.oid=o.dictnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_ts_parser o JOIN pg_catalog.pg_namespace n ON n.oid=o.prsnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_ts_template o JOIN pg_catalog.pg_namespace n ON n.oid=o.tmplnamespace WHERE n.nspname='public'
    ) AS empty,
    EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='interdomestik_runtime_rls') AS runtime,
    (SELECT n.nspowner='pg_database_owner'::regrole FROM pg_catalog.pg_namespace n
      WHERE n.nspname='public') AS owner,
    NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles r
      WHERE NOT r.rolsuper AND r.rolname NOT IN (current_user,'pg_database_owner')
      AND pg_catalog.has_schema_privilege(r.oid,'public','CREATE')) AS acl`;
  if (state?.empty !== true || state.runtime !== false || !state.owner || !state.acl)
    refuse('STATE_REFUSED');
  await requireEmptyPlatformData(sql, requireHostedPlatform);
}

export async function requireExclusiveSession(sql: MigrationExecutionSql) {
  const [state] = await sql<{ visible: boolean; isolated: boolean }[]>`
    SELECT pg_catalog.pg_has_role(current_user,'pg_read_all_stats','USAGE') AS visible,
      NOT EXISTS (SELECT 1 FROM pg_catalog.pg_stat_activity s
        WHERE s.pid <> pg_catalog.pg_backend_pid()
          AND (s.datname IS NULL OR s.datname=current_database())
          AND (s.backend_type IS NULL OR s.backend_type='client backend')) AS isolated`;
  if (state?.visible !== true || state.isolated !== true) refuse('STATE_REFUSED');
}
