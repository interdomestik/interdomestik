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
  | { baseline: true }
  | { baseline: false; reason: BaselineMiss; detail?: string; sqlState?: string };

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
