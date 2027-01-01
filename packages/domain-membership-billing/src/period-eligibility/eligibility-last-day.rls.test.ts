import { expect, it } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import {
  scratchServerMissing,
  tenantA,
  tenantB,
  withEligibilityDatabase,
} from './__tests__/eligibility.fixture';
import { binding, source } from './eligibility.rls.test-support';
import type { PeriodBinding } from './types';

const beforeMidnight = '2027-01-01T22:59:59.999Z';
const midnight = '2027-01-01T23:00:00.000Z';
const query = { through: '2027-02-01', limit: 30 };

function rowsForLastDay(): PeriodBinding[] {
  const sale = binding('individual', 'transfer-sale');
  const card = binding('individual', 'card-sale');
  const importedCompany = binding('imported', 'imported-company');
  if (
    sale.evidence?.kind !== 'individual' ||
    card.evidence?.kind !== 'individual' ||
    importedCompany.evidence?.kind !== 'imported'
  ) {
    throw new Error('Source kinds changed');
  }
  return [
    { ...sale, evidence: { ...sale.evidence, channel: 'transfer' } },
    { ...card, evidence: { ...card.evidence, channel: 'card', adapterApplied: true } },
    binding('individual', 'cash-sale'),
    binding('imported', 'prior-paid'),
    {
      ...importedCompany,
      evidence: { ...importedCompany.evidence, origin: 'prior_paid_company' },
    },
    binding('company', 'verified-seat'),
  ];
}

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'the eligibility predicate uses the last Skopje day and current restricted-role evidence',
  { timeout: 60_000 },
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withEligibilityDatabase(async ({ admin, seed }) => {
      const { createPeriodEligibilityReader } =
        await import('./eligibility-reader.rls.test-support');
      let now = new Date(beforeMidnight);
      const reader = createPeriodEligibilityReader({ ...source, now: () => now });
      const home = paymentPortTestScheduledAuthority(tenantA);
      const foreign = paymentPortTestScheduledAuthority(tenantB);
      const list = async (authority = home) => {
        const result = await reader.listCandidates(authority, query);
        if (!result.ok) throw new Error(result.code);
        return result.candidates;
      };
      const start = await list();
      expect(start).toEqual([]);

      const lastDay = rowsForLastDay();
      const early = binding('individual', 'canceled-early');
      for (const row of lastDay) await seed(row);
      await seed({ ...early, endsBefore: '2027-02-01' });
      const deniedSeat = binding('company', 'unverified-seat');
      const foreignSeat = binding('company', 'foreign-seat');
      const mismatched = binding('company', 'mismatched-evidence');
      const following = binding('individual', 'sale-after-import');
      if (
        deniedSeat.evidence?.kind !== 'company' ||
        foreignSeat.evidence?.kind !== 'company' ||
        mismatched.evidence?.kind !== 'company' ||
        following.evidence?.kind !== 'individual'
      ) {
        throw new Error('Source kinds changed');
      }
      await seed({ ...deniedSeat, evidence: { ...deniedSeat.evidence, paymentVerified: false } });
      await seed({
        ...foreignSeat,
        tenantId: tenantB,
        evidence: { ...foreignSeat.evidence, tenantId: tenantB },
      });
      await seed({ ...mismatched, evidence: { ...mismatched.evidence, tenantId: tenantB } });
      const memberId = 'member-prior-paid';
      await seed({
        ...following,
        memberId,
        startsOn: '2027-01-02',
        endsBefore: '2027-02-01',
        evidence: { ...following.evidence, memberId },
      });

      const current = await list();
      expect(current.map(row => row.periodId)).toEqual([
        ...lastDay.map(row => row.periodId).sort((a, b) => a.localeCompare(b)),
        early.periodId,
      ]);
      for (const candidate of current) {
        await expect(
          reader.withEligiblePeriod(home, candidate, period => Promise.resolve(period.periodId))
        ).resolves.toEqual({ ok: true, value: candidate.periodId });
      }
      expect(current.filter(row => row.memberId === memberId).map(row => row.kind)).toEqual([
        'imported',
      ]);
      const [foreignCandidate] = await list(foreign);
      expect(foreignCandidate?.periodId).toBe('foreign-seat');
      const observe = (period: { periodId: string }) => Promise.resolve(period.periodId);

      const canceled = current.find(row => row.periodId === early.periodId)!;
      await admin`update a0_source set revoked = true where tenant_id = ${tenantA}
        and root_id = ${early.sourceRootId}`;
      await expect(reader.withEligiblePeriod(home, canceled, observe)).resolves.toEqual({
        ok: false,
        code: 'period_unavailable',
      });
      expect((await list()).map(row => row.periodId)).not.toContain(early.periodId);

      now = new Date(midnight);
      expect(await list()).toMatchObject([
        { periodId: 'sale-after-import', memberId, kind: 'individual' },
      ]);
      for (const candidate of current) {
        await expect(reader.withEligiblePeriod(home, candidate, observe)).resolves.toEqual({
          ok: false,
          code: 'period_unavailable',
        });
      }

      const paid = { ...binding('individual', 'ended-early'), endsBefore: '2027-02-01' };
      await seed(paid);
      const terminatedBefore = '2027-01-03';
      await admin`update a0_period
        set binding = jsonb_set(binding, '{endsBefore}', to_jsonb(${terminatedBefore}::text))
        where tenant_id = ${paid.tenantId} and period_id = ${paid.periodId}`;

      now = new Date('2027-01-02T22:59:59.999Z');
      expect((await list()).find(row => row.periodId === paid.periodId)).toMatchObject({
        endsBefore: terminatedBefore,
      });
      now = new Date('2027-01-02T23:00:00.000Z');
      expect((await list()).map(row => row.periodId)).not.toContain(paid.periodId);
    });
  }
);
