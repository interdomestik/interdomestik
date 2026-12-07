import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { expect, it } from 'vitest';

import {
  paymentPortTestScheduledAuthority,
  paymentPortTestSession,
} from '../../../database/test/exchange-rates.fixture';
import { quoteIdentifier } from '../../../database/test/rls-test-connection';
import {
  at,
  scratchServerMissing,
  tenantA,
  tenantB,
  withEligibilityDatabase,
} from './__tests__/eligibility.fixture';
import { binding, source } from './eligibility.rls.test-support';
import type { PeriodBinding, PeriodKind } from './types';

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'synthetic PostgreSQL proves all three eligibility kinds, tenant scope and SELECT-only reader privileges',
  async context => {
    const skip = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (skip) return context.skip(skip);
    await withEligibilityDatabase(async ({ admin, runtime, roleName, seed }) => {
      const { createPeriodEligibilityReader } =
        await import('./eligibility-reader.rls.test-support');
      const reader = createPeriodEligibilityReader(source);
      const authority = paymentPortTestScheduledAuthority(tenantA);
      for (const kind of ['individual', 'company', 'imported'] as const) await seed(binding(kind));
      const foreignBinding = binding('individual', 'foreign');
      const foreign = {
        ...foreignBinding,
        tenantId: tenantB,
        memberId: 'member-individual',
        evidence: { ...foreignBinding.evidence!, tenantId: tenantB, memberId: 'member-individual' },
      };
      await seed(foreign);
      const page = await reader.listCandidates(authority, { through: '2027-01-02', limit: 2 });
      expect(page.ok).toBe(true);
      if (!page.ok) throw new Error(page.code);
      expect(page.candidates.map(row => row.periodId)).toEqual(['company', 'imported']);
      expect(page.next).not.toBeNull();
      const second = await reader.listCandidates(authority, {
        through: '2027-01-02',
        limit: 2,
        after: page.next!,
      });
      expect(second.ok).toBe(true);
      if (!second.ok) throw new Error(second.code);
      expect(second.candidates.map(row => row.periodId)).toEqual(['individual']);
      for (const candidate of [...page.candidates, ...second.candidates]) {
        const result = await reader.withEligiblePeriod(
          authority,
          candidate,
          async () => candidate.kind
        );
        expect(result).toEqual({ ok: true, value: candidate.kind });
        expect(Object.keys(candidate).sort()).toEqual([
          'endsBefore',
          'kind',
          'memberId',
          'periodId',
          'startsOn',
        ]);
      }
      const captured = second.candidates[0];
      const originalBinding = binding('individual');
      const changedEnd = { ...originalBinding, endsBefore: '2027-01-03' };
      await admin`update a0_period set binding = ${admin.json(changedEnd)} where period_id = 'individual'`;
      expect(
        await reader.withEligiblePeriod(authority, captured, async () => 'stale date')
      ).toMatchObject({ ok: false, code: 'period_changed' });
      await admin`update a0_period set binding = ${admin.json(originalBinding)} where period_id = 'individual'`;
      await admin`update a0_source set version = '2' where root_id = ${originalBinding.sourceRootId}`;
      expect(
        await reader.withEligiblePeriod(authority, captured, async () => 'stale source')
      ).toMatchObject({ ok: false, code: 'source_unavailable' });
      await admin`update a0_source set version = '1' where root_id = ${originalBinding.sourceRootId}`;
      expect(
        await reader.withEligiblePeriod(authority, { ...captured }, async () => 'forged')
      ).toMatchObject({ ok: false, code: 'period_unavailable' });
      const foreignPage = await reader.listCandidates(paymentPortTestScheduledAuthority(tenantB), {
        through: '2027-01-02',
        limit: 100,
      });
      if (!foreignPage.ok || foreignPage.candidates.length !== 1)
        throw new Error('Foreign fixture missing');
      expect(
        await reader.withEligiblePeriod(authority, foreignPage.candidates[0], async () => 'leaked')
      ).toMatchObject({ ok: false, code: 'period_unavailable' });
      for (const denied of [
        {} as TenantAuthority,
        paymentPortTestSession(tenantA, 'staff', 'staff'),
        paymentPortTestSession(tenantA, 'admin', 'tenant_admin'),
      ])
        expect(
          await reader.listCandidates(denied, { through: '2027-01-02', limit: 2 })
        ).toMatchObject({ ok: false, code: 'forbidden' });
      expect(
        await createPeriodEligibilityReader().listCandidates(authority, {
          through: '2027-01-02',
          limit: 2,
        })
      ).toMatchObject({ ok: false, code: 'source_unavailable' });
      const hidden = await runtime.begin(async tx => {
        await tx.unsafe(`set local role ${quoteIdentifier(roleName)}`);
        await tx`select set_config('app.current_access_tenant_id', ${tenantB}, true)`;
        return tx`select period_id from a0_period where period_id = 'individual'`;
      });
      expect(hidden).toHaveLength(0);
      for (const tenant of [null, '', '   ']) {
        expect(
          await runtime.begin(async tx => {
            await tx.unsafe(`set local role ${quoteIdentifier(roleName)}`);
            if (tenant !== null)
              await tx`select set_config('app.current_access_tenant_id', ${tenant}, true)`;
            return tx`select period_id from a0_period`;
          })
        ).toHaveLength(0);
      }
      for (const statement of [
        'select private_reference from a0_period',
        'select private_reference from a0_source',
        'update a0_source set revoked = true',
        'delete from a0_period',
        "insert into a0_source (tenant_id, root_id, version) values ('x','x','1')",
        `set role ${quoteIdentifier('postgres')}`,
      ])
        await expect(
          runtime.begin(async tx => {
            await tx.unsafe(`set local role ${quoteIdentifier(roleName)}`);
            return tx.unsafe(statement);
          })
        ).rejects.toThrow(/permission denied|not permitted|cannot set role/);
      // Canonical relational identifiers bind the source read and the lock key.
      await admin`update a0_period set root_id = 'root-company' where period_id = 'individual'`;
      expect(
        await reader.withEligiblePeriod(authority, captured, async () => 'wrong root')
      ).toMatchObject({ ok: false, code: 'source_unavailable' });
      expect(
        await reader.listCandidates(authority, { through: '2027-01-02', limit: 100 })
      ).toMatchObject({ ok: false, code: 'source_unavailable' });
      await admin`update a0_period set root_id = 'root-individual' where period_id = 'individual'`;
      const revokedBinding = binding('company', 'period-revoked');
      const sibling = {
        ...revokedBinding,
        sourceRootId: 'root-company',
        evidence: { ...revokedBinding.evidence!, sourceRootId: 'root-company' },
      };
      await seed(sibling);
      const beforeRevoke = await reader.listCandidates(authority, {
        through: '2027-01-02',
        limit: 100,
      });
      if (!beforeRevoke.ok) throw new Error(beforeRevoke.code);
      const revocable = beforeRevoke.candidates.find(item => item.periodId === sibling.periodId)!;
      const stillEligible = beforeRevoke.candidates.find(item => item.periodId === 'company')!;
      await admin`update a0_period set binding = ${admin.json({ ...sibling, revoked: true })}
        where period_id = ${sibling.periodId}`;
      expect(
        await reader.withEligiblePeriod(authority, revocable, async () => 'revoked')
      ).toMatchObject({ ok: false, code: 'period_unavailable' });
      expect(
        await reader.withEligiblePeriod(authority, stillEligible, async () => 'valid sibling')
      ).toEqual({ ok: true, value: 'valid sibling' });
      await admin`update a0_period set binding = binding - 'revoked' where period_id = ${sibling.periodId}`;
      expect(await reader.withEligiblePeriod(authority, revocable, async () => 'unknown')).toEqual({
        ok: false,
        code: 'period_unavailable',
      });
      expect(
        await reader.withEligiblePeriod(authority, stillEligible, async () => 'valid sibling')
      ).toEqual({ ok: true, value: 'valid sibling' });
      const invalidEvidence: Array<[PeriodKind, Record<string, unknown>]> = [
        ['individual', { verified: false }],
        ['individual', { verifierId: 'recorder' }],
        ['individual', { paymentSaleId: 'other-sale' }],
        ['individual', { paymentAmountMinor: '1' }],
        ['individual', { paymentCurrency: 'MKD' }],
        ['individual', { paymentReused: true }],
        ['individual', { buyerBound: false }],
        ['individual', { channel: 'card', adapterApplied: false }],
        ['individual', { channel: 'transfer', staffReferenceVerified: false }],
        ['company', { paymentVerified: false }],
        ['company', { invoiceMatched: false }],
        ['company', { listApproved: false }],
        ['company', { listVerified: false }],
        ['company', { seatInCapacity: false }],
        ['company', { memberBound: false }],
        ['company', { paymentContractYearId: 'another-year' }],
        ['company', { listContractYearId: 'another-year' }],
        ['company', { seatContractYearId: 'another-year' }],
        ['imported', { listApproved: false }],
        ['imported', { memberVerified: false }],
        ['imported', { evidenceVerified: false }],
        ['imported', { evidenceRef: '' }],
        ['imported', { importRowId: '' }],
        ['imported', { proofRowId: undefined }],
        ['imported', { decisionRowId: undefined }],
        ['imported', { decisionApproved: undefined }],
        ['imported', { proofRowId: '' }],
        ['imported', { decisionRowId: '' }],
        ['imported', { proofRowId: 'other-row' }],
        ['imported', { decisionRowId: 'other-row' }],
        ['imported', { decisionApproved: false }],
        ['imported', { sourcePaidThrough: '2027-01-02' }],
        ['imported', { origin: 'guessed' }],
        ...(['individual', 'company', 'imported'] as const).flatMap(kind =>
          ['tenantId', 'memberId', 'legalEntityId', 'sourceRootId', 'sourceVersion'].map(
            field => [kind, { [field]: 'foreign' }] as [PeriodKind, Record<string, unknown>]
          )
        ),
      ];
      for (const [index, [kind, change]] of invalidEvidence.entries()) {
        const row = binding(kind, `invalid-evidence-${index}`);
        const invalid = { ...row, evidence: Object.assign({}, row.evidence, change) };
        await seed(invalid);
        const page = await reader.listCandidates(authority, { through: '2027-01-02', limit: 100 });
        expect(page.ok).toBe(true);
        if (!page.ok) throw new Error(page.code);
        expect(
          page.candidates.some(candidate => candidate.periodId === invalid.periodId),
          JSON.stringify({ kind, change })
        ).toBe(false);
      }
      for (const [kind, change] of [
        ['individual', { channel: 'card', adapterApplied: true }],
        ['individual', { channel: 'transfer' }],
        ['imported', { origin: 'prior_paid_company' }],
      ] as const) {
        const row = binding(kind, `positive-${JSON.stringify(change)}`);
        const positive = { ...row, evidence: Object.assign({}, row.evidence, change) };
        await seed(positive);
        const page = await reader.listCandidates(authority, { through: '2027-01-02', limit: 100 });
        if (!page.ok) throw new Error(page.code);
        const candidate = page.candidates.find(item => item.periodId === positive.periodId);
        if (!candidate) throw new Error('Synthetic eligible candidate missing');
        expect(
          await reader.withEligiblePeriod(authority, candidate, async () => 'eligible')
        ).toEqual({ ok: true, value: 'eligible' });
      }
      const negatives: Array<PeriodBinding> = [
        { ...binding('company', 'revoked'), revoked: true },
        { ...binding('imported', 'missing'), evidence: null },
        { ...binding('individual', 'future'), startsOn: '2026-12-04' },
        { ...binding('individual', 'expired'), endsBefore: '2026-12-03' },
        { ...binding('individual', 'unavailable'), sourceAvailable: false },
      ];
      for (const row of negatives) {
        await seed(row);
        if (row.revoked)
          await admin`update a0_source set revoked = true where root_id = ${row.sourceRootId}`;
        const listed = await reader.listCandidates(authority, {
          through: '2027-01-02',
          limit: 100,
        });
        if (row.sourceAvailable) {
          expect(listed.ok).toBe(true);
          if (!listed.ok) throw new Error(listed.code);
          expect(listed.candidates.some(item => item.periodId === row.periodId)).toBe(false);
        } else expect(listed).toMatchObject({ ok: false, code: 'source_unavailable' });
      }
      // The immutable end is exclusive on the Skopje civil day used by the reader.
      expect(at.toISOString()).toBe('2026-12-03T12:00:00.000Z');
      const snapshot = await reader.listCandidates(authority, {
        through: '2027-01-02',
        limit: 100,
      });
      expect(snapshot).toMatchObject({ ok: false, code: 'source_unavailable' });
    });
  },
  30_000
);
