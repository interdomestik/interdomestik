import { expect, it } from 'vitest';

import { setSalePilotSwitchFixture } from '../../../../../database/test/exchange-rates-sale.fixture';
import {
  absent,
  accepted,
  completed,
  refused,
  success,
  type SaleFixture,
  type SaleOffer,
} from './individual-sales.test-support';

function cashInput(offer: SaleOffer, memberUserId: string, fiscalNumber = '001') {
  return {
    sale: { ...accepted(offer, { memberUserId }), channel: 'cash' as const },
    fiscalSeries: 'SK-01',
    fiscalNumber,
  };
}

async function expectSingleCollection(f: SaleFixture) {
  const [counts] = await f.admin`
    select
      (select count(*)::int from public.membership_payments
        where tenant_id = ${f.tenantId}) as payments,
      (select count(*)::int from public.audit_log
        where tenant_id = ${f.tenantId} and entity_type = 'membership_payment') as audits,
      (select count(*)::int from public.membership_periods
        where tenant_id = ${f.tenantId}) as periods
  `;
  expect(counts).toEqual({ payments: 1, audits: 1, periods: 0 });
}

function isPaymentPolicyDenial(error: unknown): boolean {
  const cause = error && typeof error === 'object' && 'cause' in error ? error.cause : error;
  return (
    !!cause &&
    typeof cause === 'object' &&
    'code' in cause &&
    cause.code === '42501' &&
    'message' in cause &&
    typeof cause.message === 'string' &&
    /row-level security policy for table "membership_payments"/u.test(cause.message)
  );
}

export function registerOfficeCashCases(fixture: () => Promise<SaleFixture>) {
  it('commits one receipt, hand-in and verification for one office cash collection', async () => {
    const f = await fixture();
    const { collectOfficeCash } = await import('../../../port/office-cash-collection');
    const { handInOfficeCash, verifyOfficeCash } =
      await import('../../../port/office-cash-custody');
    const lead = await f.addUser('tenant_admin', f.homeBranch);
    const wrongOffice = await f.addUser('tenant_admin', f.otherBranch);
    const offer = await f.sellable();
    const input = cashInput(offer, f.member.id);

    expect(await collectOfficeCash(f.agent.authority, input)).toEqual({
      ok: false,
      code: 'forbidden',
    });
    const [requestedCollection, concurrentCollection] = await Promise.all([
      collectOfficeCash(f.staff.authority, input),
      collectOfficeCash(f.staff.authority, input),
    ]);
    const collected = success(requestedCollection);
    expect(concurrentCollection).toEqual(collected);
    expect(collected.receipt.documentSeries).toBe('OFFICE');
    expect(collected.receipt.documentNumber).toBe(collected.receipt.saleId);
    expect(await collectOfficeCash(f.staff.authority, input)).toEqual(collected);
    expect(await collectOfficeCash(f.staff.authority, { ...input, fiscalNumber: '002' })).toEqual({
      ok: false,
      code: 'conflict',
    });

    const otherBuyer = await f.addUser('member', f.homeBranch);
    const duplicate = cashInput(offer, otherBuyer.id);
    expect(await collectOfficeCash(f.staff.authority, duplicate)).toEqual({
      ok: false,
      code: 'conflict',
    });
    expect(await f.counts(duplicate.sale.operationKey)).toEqual(absent);
    expect(await f.counts(input.sale.operationKey)).toEqual(completed);
    await expectSingleCollection(f);

    const paymentId = collected.receipt.id;
    const phase = { paymentId };
    const verify = { ...phase, channel: 'cash' };
    expect(await verifyOfficeCash(lead.authority, verify)).toEqual({ ok: false, code: 'conflict' });
    const [requestedHandIn, concurrentHandIn] = await Promise.all([
      handInOfficeCash(f.staff.authority, phase),
      handInOfficeCash(f.staff.authority, phase),
    ]);
    const handIn = success(requestedHandIn);
    expect(concurrentHandIn).toEqual(handIn);
    expect(await handInOfficeCash(f.staff.authority, phase)).toEqual(handIn);
    expect(await verifyOfficeCash(wrongOffice.authority, verify)).toEqual({
      ok: false,
      code: 'not_found',
    });
    expect(await verifyOfficeCash(f.staff.authority, verify)).toEqual({
      ok: false,
      code: 'not_found',
    });
    const [requestedVerification, concurrentVerification] = await Promise.all([
      verifyOfficeCash(lead.authority, verify),
      verifyOfficeCash(lead.authority, verify),
    ]);
    const verified = success(requestedVerification);
    expect(concurrentVerification).toEqual(verified);
    expect(await verifyOfficeCash(lead.authority, verify)).toEqual(verified);

    const audit = await f.admin`
      select action, actor_id from public.audit_log where tenant_id = ${f.tenantId}
        and entity_type = 'membership_payment' and entity_id = ${paymentId}
      order by action
    `;
    expect([...audit]).toEqual([
      { action: 'membership.cash_collected', actor_id: f.staff.id },
      { action: 'membership.cash_handed_in', actor_id: f.staff.id },
      { action: 'membership.cash_verified', actor_id: lead.id },
    ]);
    const [counts] = await f.admin`
      select (select count(*)::int from public.membership_payment_settlements
        where tenant_id = ${f.tenantId} and payment_id = ${paymentId}) as verified,
        (select count(*)::int from public.membership_periods where tenant_id = ${f.tenantId}) as periods
    `;
    expect(counts).toEqual({ verified: 1, periods: 0 });
  });

  it('replays only the existing office cash receipt after sales close', async () => {
    const f = await fixture();
    const { collectOfficeCash } = await import('../../../port/office-cash-collection');
    const offer = await f.sellable();
    const input = cashInput(offer, f.member.id);
    const original = success(await collectOfficeCash(f.staff.authority, input));
    const pendingBuyer = await f.addUser('member', f.homeBranch);
    const pending = cashInput(offer, pendingBuyer.id, '002');
    success(await f.sale(pending.sale, f.staff));
    const freshBuyer = await f.addUser('member', f.homeBranch);
    const fresh = cashInput(offer, freshBuyer.id, '003');

    await setSalePilotSwitchFixture(f.admin, f.tenantId, { enabled: false, revision: 2 });

    expect(await collectOfficeCash(f.staff.authority, input)).toEqual(original);
    expect(await collectOfficeCash(f.staff.authority, { ...input, fiscalNumber: '004' })).toEqual(
      refused('conflict')
    );
    expect(await collectOfficeCash(f.staff.authority, pending)).toEqual(refused('CLOSED'));
    expect(await collectOfficeCash(f.staff.authority, fresh)).toEqual(refused('CLOSED'));
    expect(await f.counts(input.sale.operationKey)).toEqual(completed);
    expect(await f.counts(pending.sale.operationKey)).toEqual(completed);
    expect(await f.counts(fresh.sale.operationKey)).toEqual(absent);
    await expectSingleCollection(f);
  });

  it.each(['role', 'branch'] as const)(
    'denies office cash replay and creation after the staff %s changes',
    async change => {
      const f = await fixture();
      const { collectOfficeCash } = await import('../../../port/office-cash-collection');
      const offer = await f.sellable();
      const input = cashInput(offer, f.member.id);
      success(await collectOfficeCash(f.staff.authority, input));
      const nextBuyer = await f.addUser('member', f.homeBranch);
      const fresh = cashInput(offer, nextBuyer.id, '002');
      const role = change === 'role' ? 'agent' : 'staff';
      const branchId = change === 'branch' ? f.otherBranch : f.homeBranch;
      const [updated] = await f.admin.begin(
        tx => tx`
        update public."user" set role = ${role}, branch_id = ${branchId}
        where tenant_id = ${f.tenantId} and id = ${f.staff.id}
        returning role, branch_id
      `
      );
      expect(updated).toEqual({ role, branch_id: branchId });

      // Reuse the pre-change session authority after the identity update commits.
      await expect(collectOfficeCash(f.staff.authority, input)).rejects.toSatisfy(
        isPaymentPolicyDenial
      );
      await expect(collectOfficeCash(f.staff.authority, fresh)).rejects.toSatisfy(
        isPaymentPolicyDenial
      );
      expect(await f.counts(input.sale.operationKey)).toEqual(completed);
      expect(await f.counts(fresh.sale.operationKey)).toEqual(absent);
      await expectSingleCollection(f);
    }
  );
}
