import { getTableName, isTable } from 'drizzle-orm';
import * as schema from '../schema';
import { isSeedPostgresError } from '../seed-target-tls';

export const CLAIM_VERSION = 'first-build-claimed';

export type BaselineMiss =
  | 'role-cannot-see-all-rows'
  | 'ledger-not-full-journal'
  | 'schema-differs'
  | 'unexpected-rows'
  | 'pinned-rows-differ'
  | 'inventory-failed'
  | 'search-path-differs'
  | 'replication-role-differs';

export type BaselineResult =
  { baseline: true } | { baseline: false; reason: BaselineMiss; detail?: string };

export type TargetRefusal = 'split-target' | 'first-build-target' | 'rls-integration-env';
export type BlockedDecision = {
  action: 'block';
  reason:
    | BaselineMiss
    | 'receipt-without-users'
    | 'first-build-incomplete'
    | 'first-build-contended'
    | 'not-journal-baseline'
    | 'existing-data';
  detail?: string;
};

export type FirstBuildDecision =
  BlockedDecision | { action: 'skip'; reason: 'receipt-present' } | { action: 'first-build' };

export type FirstBuildOutcome = FirstBuildDecision | { action: 'refuse'; reason: TargetRefusal };

export class SeedRunFailure extends Error {
  constructor(
    readonly stage: 'classify' | 'seed' | 'receipt',
    cause?: unknown
  ) {
    super(`Seed failed at ${stage}`, { cause });
  }
}

const seedTableNames = new Set(
  Object.values(schema).flatMap(value => (isTable(value) ? [getTableName(value)] : []))
);

function isSqlState(code: unknown): code is string {
  return typeof code === 'string' && /^[A-Z0-9]{5}$/u.test(code) && /[0-9]/u.test(code);
}

export function seedDatabaseDiagnostic(error: unknown): string {
  for (let depth = 0; depth <= 3 && error && typeof error === 'object'; depth++) {
    if (isSeedPostgresError(error) && isSqlState(error.code)) {
      const { code, table_name: table } = error;
      const tableField = table && seedTableNames.has(table) ? ` table=${table}` : '';
      return ` sqlstate=${code}${tableField}`;
    }
    error = 'cause' in error ? error.cause : undefined;
  }
  return '';
}
