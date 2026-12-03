import type { TenantTransaction } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { sql } from 'drizzle-orm';

import { skopjeDate } from '../port/calendar';
import { evaluatePeriodEligibility, isCivilDate } from './predicate';
import type {
  EligiblePeriod,
  EligibilityRefusal,
  PeriodCursor,
  PeriodQuery,
  PeriodSource,
  PeriodBinding,
} from './types';

const refusal = (code: EligibilityRefusal['code']): EligibilityRefusal => ({ ok: false, code });
const identifier = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 255;

export const eligibilitySourceLockKey = (tenantId: string, sourceRootId: string) =>
  JSON.stringify(['wp07:eligibility:source', tenantId, sourceRootId]);
export const eligibilityPeriodLockKey = (tenantId: string, periodId: string) =>
  JSON.stringify(['wp07:eligibility:period', tenantId, periodId]);

function scheduledTenant(authority: TenantAuthority): string | null {
  try {
    const scope = readTenantAuthority(authority);
    return scope.purpose === 'scheduled-work' &&
      scope.principal === null &&
      scope.tenantId === scope.accessTenantId &&
      identifier(scope.tenantId)
      ? scope.tenantId
      : null;
  } catch {
    return null;
  }
}

async function transactionScope(tx: TenantTransaction, tenantId: string) {
  const [scope] = await tx.execute<{ isolation: string; home: string; access: string }>(sql`
    select current_setting('transaction_isolation') as isolation,
           current_setting('app.current_tenant_id', true) as home,
           current_setting('app.current_access_tenant_id', true) as access
  `);
  if (scope?.isolation !== 'read committed') return refusal('isolation_required');
  if (scope.home !== tenantId || scope.access !== tenantId) return refusal('forbidden');
  return null;
}

function afterCursor(row: PeriodCursor, cursor: PeriodCursor) {
  return (
    row.endsBefore > cursor.endsBefore ||
    (row.endsBefore === cursor.endsBefore && row.periodId > cursor.periodId)
  );
}

type CandidateSnapshot = Pick<
  PeriodBinding,
  | 'tenantId'
  | 'periodId'
  | 'memberId'
  | 'legalEntityId'
  | 'kind'
  | 'startsOn'
  | 'endsBefore'
  | 'sourceRootId'
  | 'sourceVersion'
>;
const snapshotKeys = [
  'tenantId',
  'periodId',
  'memberId',
  'legalEntityId',
  'kind',
  'startsOn',
  'endsBefore',
  'sourceRootId',
  'sourceVersion',
] as const;
function capture(binding: PeriodBinding): CandidateSnapshot {
  return Object.freeze(
    Object.fromEntries(snapshotKeys.map(key => [key, binding[key]]))
  ) as CandidateSnapshot;
}
function samePeriod(expected: CandidateSnapshot, binding: PeriodBinding) {
  return snapshotKeys.every(key => expected[key] === binding[key]);
}

/** A0 has no source by default. An adapter is supplied only by the synthetic proof. */
export function createPeriodEligibilityReader(options?: PeriodSource & { now?: () => Date }) {
  const now = options?.now ?? (() => new Date());
  const candidates = new WeakMap<EligiblePeriod, CandidateSnapshot>();

  async function listCandidates(authority: TenantAuthority, query: PeriodQuery) {
    const tenantId = scheduledTenant(authority);
    if (!tenantId) return refusal('forbidden');
    if (
      !query ||
      !isCivilDate(query.through) ||
      !Number.isSafeInteger(query.limit) ||
      query.limit < 1 ||
      query.limit > 100 ||
      (query.after && (!isCivilDate(query.after.endsBefore) || !identifier(query.after.periodId)))
    ) {
      return refusal('invalid');
    }
    if (!options) return refusal('source_unavailable');
    return withTenantAuthority(authority, async tx => {
      const denied = await transactionScope(tx, tenantId);
      if (denied) return denied;
      const rows = await options.list(tx, tenantId, query);
      if (!rows || rows.length > query.limit) return refusal('source_unavailable');
      const selected: EligiblePeriod[] = [];
      let previous = query.after;
      const asOf = skopjeDate(now());
      for (const row of rows) {
        if (
          row.tenantId !== tenantId ||
          !identifier(row.periodId) ||
          !isCivilDate(row.endsBefore) ||
          row.endsBefore > query.through ||
          (previous && !afterCursor(row, previous)) ||
          row.sourceAvailable !== true ||
          !['individual', 'company', 'imported'].includes(row.kind)
        ) {
          return refusal('source_unavailable');
        }
        previous = { endsBefore: row.endsBefore, periodId: row.periodId };
        const eligible = evaluatePeriodEligibility(row, asOf);
        if (eligible) {
          candidates.set(eligible, capture(row));
          selected.push(eligible);
        }
      }
      return {
        ok: true,
        candidates: selected,
        next: rows.length === query.limit ? (previous ?? null) : null,
      } as const;
    });
  }

  async function withEligiblePeriod<T>(
    authority: TenantAuthority,
    candidate: EligiblePeriod,
    use: (tx: TenantTransaction, period: EligiblePeriod) => Promise<T>
  ) {
    const tenantId = scheduledTenant(authority);
    if (!tenantId) return refusal('forbidden');
    if (!candidate || typeof candidate !== 'object' || typeof use !== 'function')
      return refusal('invalid');
    const expected = candidates.get(candidate);
    if (!expected || expected.tenantId !== tenantId) return refusal('period_unavailable');
    if (!options) return refusal('source_unavailable');
    return withTenantAuthority(authority, async tx => {
      const denied = await transactionScope(tx, tenantId);
      if (denied) return denied;
      const anchor = await options.read(tx, tenantId, expected.periodId);
      if (!anchor) return refusal('period_unavailable');
      if (anchor.sourceAvailable !== true) return refusal('source_unavailable');
      const initial = evaluatePeriodEligibility(anchor, skopjeDate(now()));
      if (!initial) return refusal('period_unavailable');
      if (!samePeriod(expected, anchor)) return refusal('period_changed');
      await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtextextended(
        ${eligibilitySourceLockKey(tenantId, expected.sourceRootId)}, 0))`);
      await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtextextended(
        ${eligibilityPeriodLockKey(tenantId, expected.periodId)}, 0))`);
      const current = await options.read(tx, tenantId, expected.periodId);
      if (!current) return refusal('period_unavailable');
      if (current.sourceAvailable !== true) return refusal('source_unavailable');
      const eligible = evaluatePeriodEligibility(current, skopjeDate(now()));
      if (!eligible) return refusal('period_unavailable');
      if (!samePeriod(expected, current)) {
        return refusal('period_changed');
      }
      if (scheduledTenant(authority) !== tenantId) return refusal('forbidden');
      return { ok: true, value: await use(tx, eligible) } as const;
    });
  }

  return { listCandidates, withEligiblePeriod };
}
