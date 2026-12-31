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

function identifierField(label: 'table' | 'constraint', value: unknown): string {
  return typeof value === 'string' && /^[a-z_][a-z0-9_]{0,62}$/u.test(value)
    ? ` ${label}=${value}`
    : '';
}

export function seedDatabaseDiagnostic(error: unknown): string {
  // SeedRunFailure and query wrappers can carry SQL and values. Read only the driver fields.
  for (let depth = 0; depth <= 3 && error && typeof error === 'object'; depth++) {
    const code = 'code' in error ? error.code : undefined;
    if (typeof code === 'string' && /^[A-Z0-9]{5}$/u.test(code)) {
      const table = identifierField('table', 'table_name' in error ? error.table_name : undefined);
      const constraint = identifierField(
        'constraint',
        'constraint_name' in error ? error.constraint_name : undefined
      );
      return ` sqlstate=${code}${table}${constraint}`;
    }
    error = 'cause' in error ? error.cause : undefined;
  }
  return '';
}
