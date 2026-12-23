import type postgres from 'postgres';

export type LedgerSql = postgres.ReservedSql<Record<never, never>>;
export type MigrationLedgerErrorCode =
  | 'MIGRATION_LEDGER_PLAN_CAPABILITY_REJECTED'
  | 'MIGRATION_LEDGER_ABORTED'
  | 'MIGRATION_LEDGER_TRANSACTION_FAILED'
  | 'MIGRATION_LEDGER_LOCK_TIMEOUT'
  | 'MIGRATION_LEDGER_CATALOG_REJECTED'
  | 'MIGRATION_LEDGER_OWNER_REJECTED'
  | 'MIGRATION_LEDGER_ACL_REJECTED'
  | 'MIGRATION_LEDGER_SHAPE_REJECTED'
  | 'MIGRATION_LEDGER_PREFIX_REJECTED'
  | 'MIGRATION_LEDGER_CLEANUP_FAILED';

export type LedgerRow = Readonly<{
  id: string;
  hash: string | null;
  created_at: string | null;
}>;
export type LedgerOwner = Readonly<{ name: string; oid: string }>;
export type LedgerCatalogProbe = Readonly<{
  schema_count: number;
  table_count: number;
  sequence_count: number;
  current_role_oid: string;
  schema_owner_oid: string | null;
  schema_owner_name: string | null;
  schema_acl_ok: boolean | null;
  table_owner_oid: string | null;
  sequence_owner_oid: string | null;
  table_acl_ok: boolean | null;
  sequence_acl_ok: boolean | null;
  table_shape_ok: boolean | null;
}>;
export type LedgerCatalogState = 'schema_absent' | 'table_absent' | 'table_present';
export type LedgerPrefixResult = Readonly<{
  ledgerState: 'exact_prefix' | 'all_applied';
  appliedMigrations: number;
}>;
export type MigrationLedgerSummary = Readonly<{
  contract_version: 'canonical_migration_ledger_inspection_v1';
  ledger_state: 'schema_absent' | 'table_absent' | 'exact_prefix' | 'all_applied';
  applied_migrations: number;
  pending_migrations: number;
  callback_plan_sha256: string;
  read_only: true;
  execution_authorized: false;
}>;
export type MigrationLedgerResult =
  | Readonly<{ ok: true; summary: MigrationLedgerSummary }>
  | Readonly<{ ok: false; error: Readonly<{ code: MigrationLedgerErrorCode }> }>;

export class MigrationLedgerFault extends Error {
  constructor(readonly code: MigrationLedgerErrorCode) {
    super(code);
    this.name = 'MigrationLedgerFault';
  }
}

export function migrationLedgerFailure(code: MigrationLedgerErrorCode): MigrationLedgerResult {
  return Object.freeze({ ok: false, error: Object.freeze({ code }) });
}

function reject(code: MigrationLedgerErrorCode): never {
  throw new MigrationLedgerFault(code);
}

function validProbe(row: LedgerCatalogProbe) {
  const counts = [row.schema_count, row.table_count, row.sequence_count];
  const owners = [row.schema_owner_oid, row.table_owner_oid, row.sequence_owner_oid];
  const checks = [row.schema_acl_ok, row.table_acl_ok, row.sequence_acl_ok, row.table_shape_ok];
  return (
    counts.every(count => Number.isInteger(count) && count >= 0) &&
    typeof row.current_role_oid === 'string' &&
    row.current_role_oid.length > 0 &&
    owners.every(oid => oid === null || (typeof oid === 'string' && oid.length > 0)) &&
    (row.schema_owner_name === null || typeof row.schema_owner_name === 'string') &&
    checks.every(value => value === null || typeof value === 'boolean')
  );
}

export function validateLedgerCatalog(
  row: LedgerCatalogProbe | undefined,
  owner?: LedgerOwner
): LedgerCatalogState {
  if (!row || !validProbe(row)) reject('MIGRATION_LEDGER_CATALOG_REJECTED');
  if (row.schema_count === 0) {
    if (row.table_count || row.sequence_count) reject('MIGRATION_LEDGER_CATALOG_REJECTED');
    return 'schema_absent';
  }
  if (row.schema_count !== 1) reject('MIGRATION_LEDGER_CATALOG_REJECTED');
  const expectedOid = owner?.oid ?? row.current_role_oid;
  if (row.schema_owner_oid !== expectedOid || (owner && row.schema_owner_name !== owner.name))
    reject('MIGRATION_LEDGER_OWNER_REJECTED');
  if (row.schema_acl_ok !== true) reject('MIGRATION_LEDGER_ACL_REJECTED');
  if (row.table_count === 0 && row.sequence_count === 0) return 'table_absent';
  if (row.table_count !== 1 || row.sequence_count !== 1) reject('MIGRATION_LEDGER_SHAPE_REJECTED');
  if (row.table_owner_oid !== expectedOid || row.sequence_owner_oid !== expectedOid)
    reject('MIGRATION_LEDGER_OWNER_REJECTED');
  if (row.table_acl_ok !== true || row.sequence_acl_ok !== true)
    reject('MIGRATION_LEDGER_ACL_REJECTED');
  if (row.table_shape_ok !== true) reject('MIGRATION_LEDGER_SHAPE_REJECTED');
  return 'table_present';
}
