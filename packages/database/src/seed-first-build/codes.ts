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

function isSqlState(code: unknown): code is string {
  return typeof code === 'string' && /^[A-Z0-9]{5}$/u.test(code) && /[0-9]/u.test(code);
}

function checkedSqlState(error: unknown): string {
  for (let depth = 0; depth <= 3 && error && typeof error === 'object'; depth++) {
    // postgres.js sets the name and severity when parsing a server ErrorResponse.
    // Socket errors pass through as native errors without these server fields.
    if (
      error instanceof Error &&
      error.name === 'PostgresError' &&
      'severity' in error &&
      typeof error.severity === 'string' &&
      'code' in error
    ) {
      // Read once: only the value that was checked may be printed.
      const { code } = error;
      if (isSqlState(code)) return ` sqlstate=${code}`;
    }
    error = 'cause' in error ? error.cause : undefined;
  }
  return '';
}

/** An error that refuses to be read still leaves the line with its stage. */
export function seedDatabaseDiagnostic(error: unknown): string {
  try {
    return checkedSqlState(error);
  } catch {
    return '';
  }
}
