import { leadPaymentAttempts } from '@interdomestik/database/schema';
import { and, eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { restricted } from '../../../../../database/test/exchange-rates.fixture';
import { setSalePilotSwitchFixture } from '../../../../../database/test/exchange-rates-sale.fixture';
import {
  accepted,
  cashMarkets,
  collected,
  sellUnder,
  success,
  type SaleFixture,
} from './individual-sales.test-support';
import { convertLeadToMember, decideCash, startPayment } from './lead-commands.test-support';

const notice = { title: 'Synthetic payment notice', content: 'Synthetic payment update' };
const copy = { en: notice, sq: notice, mk: notice, sr: notice, de: notice };

async function start(f: SaleFixture, offer: Awaited<ReturnType<SaleFixture['offer']>>) {
  const leadId = await f.lead();
  const { buyer: _, ...quote } = accepted(offer, { leadId });
  const { attemptId } = success(
    await startPayment(
      { authority: f.agent.authority, agentId: f.agent.id, branchId: f.homeBranch },
      { ...quote, leadId, channel: 'cash', collectionCurrency: offer.collectionCurrency }
    )
  );
  const { withTenantAuthority } = await import('@interdomestik/database/tenant-authority-context');
  const { cashVersion } = await import('../../../../../domain-leads/src/cash-decision');
  const [attempt] = await withTenantAuthority(f.staff.authority, tx =>
    tx
      .select({ saleId: leadPaymentAttempts.saleId, version: cashVersion() })
      .from(leadPaymentAttempts)
      .where(
        and(eq(leadPaymentAttempts.id, attemptId), eq(leadPaymentAttempts.tenantId, f.tenantId))
      )
  );
  const decision = { decision: 'approve', attemptId, observedVersion: attempt.version } as const;
  const rejection = { ...decision, decision: 'reject', note: 'Synthetic reason' } as const;
  const admission = { kind: 'verified_cash', attemptId } as const;
  return {
    leadId,
    attemptId,
    saleId: attempt.saleId,
    approve: (actor = f.staff) => decideCash(actor.authority, decision, copy, false),
    reject: () => decideCash(f.staff.authority, rejection, copy, false),
    fulfill: (actor = f.staff) => convertLeadToMember(actor.authority, { leadId, admission }),
  };
}

async function committed(f: SaleFixture, checkout: Awaited<ReturnType<typeof start>>) {
  return restricted(
    f.admin,
    f.tenantId,
    tx => tx`
    select lead.status as lead_status, a.status as attempt_status, a.verified_by,
      s.id as sale_id, s.price_minor::text, s.price_currency,
      a.sale_id as payment_sale_id, a.amount::text, a.currency,
      ch.sale_id as charge_sale_id, ch.amount_mkd_minor::text as charge_amount,
      u.id as member_id, sub.id as subscription_id, sub.plan_id, sub.plan_key,
      (select count(*)::int from audit_log
       where tenant_id = a.tenant_id and entity_id = a.id and action = 'VERIFY_PAYMENT_APPROVE') as approvals
    from lead_payment_attempts a
    join member_leads lead on (lead.tenant_id, lead.id) = (a.tenant_id, a.lead_id)
    join membership_sales s on (s.tenant_id, s.lead_id, s.id) = (a.tenant_id, a.lead_id, a.sale_id)
    join membership_ledger_entries ch on (ch.tenant_id, ch.sale_id) = (s.tenant_id, s.id)
      and ch.kind = 'charge'
    left join "user" u on (u.tenant_id, u.id) = (lead.tenant_id, lead.converted_user_id)
    left join subscriptions sub on (sub.tenant_id, sub.user_id, sub.id) =
      (s.tenant_id, u.id, 'sub_sale_' || s.id)
    where a.tenant_id = ${f.tenantId} and a.id = ${checkout.attemptId}`
  );
}

async function expectNoFulfillment(f: SaleFixture, checkout: Awaited<ReturnType<typeof start>>) {
  const [state] = await restricted(
    f.admin,
    f.tenantId,
    tx => tx`
    select l.converted_user_id,
      (select count(*)::int from "user" u
       where (u.tenant_id, u.email) = (l.tenant_id, l.email) and u.id <> ${f.member.id}) as members,
      (select count(*)::int from subscriptions where tenant_id=l.tenant_id) as subscriptions
    from member_leads l where (l.tenant_id,l.id)=(${f.tenantId},${checkout.leadId})`
  );
  expect(state).toEqual({ converted_user_id: null, members: 0, subscriptions: 0 });
}

export function registerLeadCashFulfillmentCases(fixture: () => Promise<SaleFixture>) {
  it('offers no cash for a price that no payment attempt can hold', async () => {
    const f = await fixture();
    await f.sellable();
    const planId = await f.plan({ price: '350000.00' });
    success(await f.publish({ planId, legalEntityId: f.legalEntityId }));
    const { offer } = success(await f.quote(planId));
    expect(offer).toMatchObject({ amountMkdMinor: 2_152_500_000n, collectionCurrency: null });

    const leadId = await f.lead();
    const { buyer: _, ...quote } = accepted(offer, { leadId });
    await expect(
      startPayment(
        { authority: f.agent.authority, agentId: f.agent.id, branchId: f.homeBranch },
        { ...quote, leadId, channel: 'cash', collectionCurrency: 'MKD' }
      )
    ).resolves.toEqual({ ok: false, code: 'stale_offer' });
    expect(await f.counts(quote.operationKey)).toEqual({ claims: 0, sales: 0, charges: 0 });

    // The same price fits where the agent collects the euro price itself.
    await sellUnder(f, 'XK');
    const kosovan = success(await f.quote(planId)).offer;
    expect(kosovan).toMatchObject({ amountMkdMinor: 2_152_500_000n, collectionCurrency: 'EUR' });
  });

  it.each(cashMarkets)(
    'under the law %s keeps verified cash on failure and fulfills the frozen Basic sale once after closure',
    async law => {
      const f = await fixture();
      await f.sellable();
      const offer = await sellUnder(f, law);
      const checkout = await start(f, offer);
      const foreignBranch = await f.addUser('staff', f.otherBranch);
      await expect(checkout.approve(f.agent)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(checkout.approve(f.foreignOwner)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(checkout.approve(foreignBranch)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(await committed(f, checkout)).toMatchObject([
        { attempt_status: 'pending', approvals: 0 },
      ]);

      await setSalePilotSwitchFixture(f.admin, f.tenantId, { enabled: false, revision: 2 });
      await expect(checkout.approve()).rejects.toMatchObject({ code: 'CLOSED' });
      await expect(checkout.fulfill()).rejects.toThrow('Lead payment is not verified');
      await setSalePilotSwitchFixture(f.admin, f.tenantId, { enabled: true, revision: 3 });
      await expect(checkout.approve()).resolves.toMatchObject({ status: 'succeeded' });
      await setSalePilotSwitchFixture(f.admin, f.tenantId, { enabled: false, revision: 4 });

      await expect(checkout.fulfill(f.agent)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(checkout.fulfill(f.foreignOwner)).rejects.toThrow('Lead not found');
      await expect(checkout.fulfill(foreignBranch)).rejects.toMatchObject({ code: 'NOT_FOUND' });

      const [lead] = await f.admin<
        { email: string }[]
      >`select email from member_leads where id=${checkout.leadId}`;
      await f.admin`update member_leads set email=${f.member.id + '@example.test'} where id=${checkout.leadId}`;
      await expect(checkout.fulfill()).rejects.toMatchObject({ name: 'MemberEmailConflictError' });
      await expectNoFulfillment(f, checkout);
      expect(await committed(f, checkout)).toMatchObject([
        {
          lead_status: 'paid',
          attempt_status: 'succeeded',
          verified_by: f.staff.id,
          sale_id: checkout.saleId,
          member_id: null,
          subscription_id: null,
          approvals: 1,
        },
      ]);
      await f.admin`update member_leads set email=${lead.email} where id=${checkout.leadId}`;

      await expect(checkout.approve()).resolves.toMatchObject({ status: 'succeeded' });
      // Discard the first committed fulfillment response before replaying it.
      await checkout.fulfill();
      await expect(checkout.fulfill()).resolves.toBeNull();
      expect(await committed(f, checkout)).toEqual([
        {
          lead_status: 'converted',
          attempt_status: 'succeeded',
          verified_by: f.staff.id,
          sale_id: checkout.saleId,
          payment_sale_id: checkout.saleId,
          charge_sale_id: checkout.saleId,
          price_minor: offer.listPriceMinor.toString(),
          price_currency: offer.priceCurrency,
          ...collected(law, offer),
          charge_amount: offer.amountMkdMinor.toString(),
          member_id: expect.any(String),
          subscription_id: 'sub_sale_' + checkout.saleId,
          plan_id: 'basic',
          plan_key: f.planId,
          approvals: 1,
        },
      ]);
      expect(
        await restricted(
          f.admin,
          f.tenantId,
          tx => tx`
      select (select count(*)::int from "user" where tenant_id=${f.tenantId} and email=${lead.email}) as members,
        (select count(*)::int from subscriptions where tenant_id=${f.tenantId}) as subscriptions
    `
        )
      ).toEqual([{ members: 1, subscriptions: 1 }]);
    }
  );

  it.each(cashMarkets)('under the law %s names the recorded money in a rejection', async law => {
    const f = await fixture();
    await f.sellable();
    const offer = await sellUnder(f, law);
    const { amount, currency } = collected(law, offer);
    const checkout = await start(f, offer);
    await expect(checkout.reject()).resolves.toMatchObject({
      status: 'rejected',
      rejection: { amount: Number(amount), currency },
    });
    const [receipt] = await f.admin`select metadata from audit_log
      where entity_id = ${checkout.attemptId} and action = 'VERIFY_PAYMENT_REJECT'`;
    expect(receipt.metadata).toMatchObject({ amount: Number(amount), currency });
  });

  it.each(cashMarkets)(
    'under the law %s refuses changed money at approval and a voided sale at approval and fulfillment',
    async law => {
      const f = await fixture();
      await f.sellable();
      const offer = await sellUnder(f, law);
      const own = collected(law, offer);
      const crossed = collected(law === 'XK' ? 'MK' : 'XK', offer);
      const checkout = await start(f, offer);
      await f.admin`update lead_payment_attempts set amount=amount+100 where id=${checkout.attemptId}`;
      await expect(checkout.approve()).rejects.toMatchObject({ code: 'CONFLICT' });
      for (const wrong of [{ ...own, currency: crossed.currency }, crossed]) {
        await f.admin`update lead_payment_attempts set amount=${wrong.amount}::int, currency=${wrong.currency}
        where id=${checkout.attemptId}`;
        await expect(checkout.approve()).rejects.toMatchObject({ code: 'CONFLICT' });
      }
      expect(await committed(f, checkout)).toMatchObject([
        { attempt_status: 'pending', approvals: 0 },
      ]);
      await f.admin`update lead_payment_attempts set amount=${own.amount}::int, currency=${own.currency}
      where id=${checkout.attemptId}`;
      await expect(checkout.approve()).resolves.toMatchObject({ status: 'succeeded' });

      const pending = await start(f, offer);
      await f.admin`update membership_sales set voided_at=now(), voided_by=${f.owner.id}, void_reason='Synthetic void'
      where tenant_id=${f.tenantId} and id in (${checkout.saleId},${pending.saleId})`;
      await expect(pending.approve()).rejects.toMatchObject({ code: 'CONFLICT' });
      await expect(checkout.fulfill()).rejects.toThrow('Lead payment is not verified');
      expect(await committed(f, pending)).toMatchObject([
        { attempt_status: 'pending', approvals: 0 },
      ]);
      expect(await committed(f, checkout)).toMatchObject([
        { attempt_status: 'succeeded', approvals: 1 },
      ]);
      await expectNoFulfillment(f, checkout);
    }
  );
}
