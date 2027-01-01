import { expect, it } from 'vitest';

import { absent, accepted, success, type SaleFixture } from './individual-sales.test-support';

export { collectOfficeCash } from '../../../port/office-cash-collection';

export function registerOfficeCashCases(fixture: () => Promise<SaleFixture>) {
  it('commits one receipt, hand-in and verification for one office cash collection', async () => {
    const f = await fixture();
    const { collectOfficeCash } = await import('../../../port/office-cash-collection');
    const { handInOfficeCash, verifyOfficeCash } =
      await import('../../../port/office-cash-custody');
    const lead = await f.addUser('tenant_admin', f.homeBranch);
    const wrongOffice = await f.addUser('tenant_admin', f.otherBranch);
    const offer = await f.sellable();
    const input = {
      sale: { ...accepted(offer, { memberUserId: f.member.id }), channel: 'cash' as const },
      fiscalSeries: 'SK-01',
      fiscalNumber: '001',
    };

    expect(await collectOfficeCash(f.agent.authority, input)).toEqual({
      ok: false,
      code: 'forbidden',
    });
    const collected = success(await collectOfficeCash(f.staff.authority, input));
    expect(collected.receipt.documentSeries).toBe('OFFICE');
    expect(collected.receipt.documentNumber).toBe(collected.receipt.saleId);
    expect(await collectOfficeCash(f.staff.authority, input)).toEqual(collected);
    expect(await collectOfficeCash(f.staff.authority, { ...input, fiscalNumber: '002' })).toEqual({
      ok: false,
      code: 'conflict',
    });

    const otherBuyer = await f.addUser('member', f.homeBranch);
    const duplicate = {
      ...input,
      sale: { ...accepted(offer, { memberUserId: otherBuyer.id }), channel: 'cash' as const },
    };
    expect(await collectOfficeCash(f.staff.authority, duplicate)).toEqual({
      ok: false,
      code: 'conflict',
    });
    expect(await f.counts(duplicate.sale.operationKey)).toEqual(absent);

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
}
