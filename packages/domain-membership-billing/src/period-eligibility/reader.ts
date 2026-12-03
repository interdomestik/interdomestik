import type { TenantAuthority } from '@interdomestik/database/tenant-authority';

import type { EligiblePeriod, EligibilityRefusal, PeriodCursor, PeriodQuery } from './types';

/** A0 contract only. Production evidence, grants and callers require their own reviewed scope. */
export interface PeriodEligibilityReader {
  listCandidates(
    authority: TenantAuthority,
    query: PeriodQuery
  ): Promise<
    | EligibilityRefusal
    | Readonly<{
        ok: true;
        candidates: readonly EligiblePeriod[];
        next: PeriodCursor | null;
      }>
  >;
  withEligiblePeriod<T>(
    authority: TenantAuthority,
    candidate: EligiblePeriod,
    observe: (period: EligiblePeriod) => Promise<T>
  ): Promise<EligibilityRefusal | Readonly<{ ok: true; value: T }>>;
}
