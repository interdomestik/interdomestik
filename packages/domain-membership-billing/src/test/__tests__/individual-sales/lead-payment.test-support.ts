import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  paymentPortTestScheduledAuthority,
  paymentPortTestSession,
  runtimeRole,
} from '../../../../../database/test/exchange-rates.fixture';
import { setSalePilotSwitchFixture } from '../../../../../database/test/exchange-rates-sale.fixture';
import {
  absent,
  accepted,
  cashMarkets,
  collected,
  completed,
  refused,
  sellUnder,
  success,
  type SaleFixture,
} from './individual-sales.test-support';
import { startPayment } from './lead-commands.test-support';

function maker(f: SaleFixture, actor = f.agent) {
  return { authority: actor.authority, agentId: actor.id, branchId: actor.branchId! };
}

function cash(leadId: string, offer: Awaited<ReturnType<SaleFixture['offer']>>) {
  const { buyer: _, ...quote } = accepted(offer, { leadId });
  const { collectionCurrency } = offer;
  return { ...quote, leadId, channel: 'cash' as const, collectionCurrency };
}

async function effects(f: SaleFixture, leadId: string) {
  const [lead] = await f.admin`select status from member_leads where id = ${leadId}`;
  const attempts =
    await f.admin`select id, lead_id, tenant_id, sale_id, method, status, amount, currency
    from lead_payment_attempts where lead_id = ${leadId}`;
  const audit = await f.admin`select id, actor_id, actor_role, entity_type, entity_id from audit_log
    where tenant_id = ${f.tenantId} and action = 'lead.cash_attempt_created'`;
  return { lead: lead.status, attempts: [...attempts], audit: [...audit] };
}

export function registerSaleOfferListCases(fixture: () => Promise<SaleFixture>) {
  it('lists the active Basic and Standard offers for the bound home tenant only', async () => {
    const f = await fixture();
    const foreign = await fixture();
    const offer = await f.sellable();
    await foreign.sellable();
    const standard = await f.plan({ tier: 'standard', price: '20.00' });
    success(await f.publish({ planId: standard, legalEntityId: f.legalEntityId }));
    const withdrawn = await f.plan();
    const inactive = await f.plan();
    const company = await f.plan({ tier: 'business' });
    for (const planId of [withdrawn, inactive, company]) {
      const { version } = success(await f.publish({ planId, legalEntityId: f.legalEntityId }));
      if (planId === withdrawn) success(await f.withdraw(version.id));
    }
    await f.admin`update membership_plans set is_active = false where id = ${inactive}`;

    const { authority } = f.agent;
    const { offers } = success(await f.port.listSaleOffers(authority, f.agent));
    expect(offers).toHaveLength(2);
    expect(offers).toEqual(
      expect.arrayContaining([
        { planId: f.planId, tier: 'basic', offer },
        { planId: standard, tier: 'standard', offer: success(await f.quote(standard)).offer },
      ])
    );
    expect(await f.port.listSaleOffers(f.member.authority, f.member)).toEqual(refused('forbidden'));
    expect(await f.port.listSaleOffers(paymentPortTestScheduledAuthority(f.tenantId))).toEqual(
      refused('forbidden')
    );
    expect(await f.port.listSaleOffers(authority, foreign.agent)).toEqual(refused('forbidden'));
    const delegated = paymentPortTestSession(
      f.tenantId,
      f.agent.id,
      'agent',
      f.homeBranch,
      foreign.tenantId
    );
    expect(await f.port.listSaleOffers(delegated, f.agent)).toEqual(refused('forbidden'));
  });

  it('names the collection currency of the market and none for another law', async () => {
    const f = await fixture();
    const macedonian = await f.sellable();
    expect(macedonian.collectionCurrency).toBe('MKD');
    for (const [law, collectionCurrency] of [
      ['XK', 'EUR'],
      ['AL', null],
      ['KS', null],
    ] as const) {
      expect(await sellUnder(f, law)).toEqual({ ...macedonian, collectionCurrency });
    }
  });

  it('preserves missing and stale rate refusals and permits a genuinely empty list', async () => {
    const f = await fixture();
    expect(await f.port.listSaleOffers(f.agent.authority, f.agent)).toEqual({
      ok: true,
      offers: [],
    });
    success(await f.publish());
    expect(await f.port.listSaleOffers(f.agent.authority, f.agent)).toEqual(
      refused('rate_unavailable')
    );
    await f.addUnverifiedRate();
    expect(await f.port.listSaleOffers(f.agent.authority, f.agent)).toEqual(refused('stale_rate'));
  });
}

export function registerLeadPaymentCases(fixture: () => Promise<SaleFixture>) {
  it('admits a privacy stop check for a linked attempt only with the inventory row', async () => {
    const f = await fixture();
    const leadId = await f.lead();
    const offer = await f.sellable();
    success(await startPayment(maker(f), cash(leadId, offer)));
    const requestId = randomUUID();

    await f.admin.begin(async tx => {
      await tx`update public.member_leads set converted_user_id = ${f.member.id}
        where (tenant_id, id) = (${f.tenantId}, ${leadId})`;
      await tx`insert into public.privacy_requests (id, tenant_id, user_id, kind, proof, opened_by)
        select ${requestId}, u.tenant_id, u.id, 'erase',
          encode(sha256(convert_to(${requestId} || ':' || lower(btrim(u.email)), 'UTF8')), 'hex'),
          session_user
        from public."user" u where (u.tenant_id, u.id) = (${f.tenantId}, ${f.member.id})`;
      await tx`select set_config('privacy.request', ${requestId}, true),
        set_config('privacy.tenant', ${f.tenantId}, true)`;

      await tx.savepoint(async restrictedTx => {
        await restrictedTx`set local role interdomestik_privacy_owner`;
        await restrictedTx`select public.privacy_stops(${requestId})`;
        await restrictedTx`reset role`;
      });
      await expect(
        tx.savepoint(async withoutMap => {
          await withoutMap`delete from public.privacy_map_links
            where table_name = 'lead_payment_attempts'`;
          await withoutMap`delete from public.privacy_map
            where table_name = 'lead_payment_attempts'`;
          await withoutMap`set local role interdomestik_privacy_owner`;
          await withoutMap`select public.privacy_stops(${requestId})`;
        })
      ).rejects.toMatchObject({ code: 'P1314', message: 'MAP_INCOMPLETE' });
    });
  });

  it.each(cashMarkets)(
    'under the law %s commits the exact snapshot, one charge, one linked attempt and maker audit, then replays',
    async law => {
      const f = await fixture();
      const leadId = await f.lead();
      await f.sellable();
      const offer = await sellUnder(f, law);
      const money = collected(law, offer);
      const input = cash(leadId, offer);
      const original = success(await startPayment(maker(f), input));
      const [sale] = await f.admin`select id, lead_id, tenant_id, legal_entity_id, plan_version_id,
      price_minor::text, price_currency, terms_version, rate_id, rate::text, rate_effective_on::text,
      amount_mkd_minor::text from membership_sales where operation_key = ${input.operationKey}`;
      expect(sale).toEqual({
        id: expect.any(String),
        lead_id: leadId,
        tenant_id: f.tenantId,
        legal_entity_id: offer.legalEntityId,
        plan_version_id: offer.planVersionId,
        price_minor: offer.listPriceMinor.toString(),
        price_currency: offer.priceCurrency,
        terms_version: offer.termsVersion,
        rate_id: offer.rateId,
        rate: '61.50000000',
        rate_effective_on: offer.rateEffectiveOn,
        amount_mkd_minor: offer.amountMkdMinor.toString(),
      });
      const snapshot = await effects(f, leadId);
      expect(snapshot).toEqual({
        lead: 'payment_pending',
        attempts: [
          {
            id: original.attemptId,
            lead_id: leadId,
            tenant_id: f.tenantId,
            sale_id: sale.id,
            method: 'cash',
            status: 'pending',
            amount: Number(money.amount),
            currency: money.currency,
          },
        ],
        audit: [
          {
            id: `lead.cash_attempt_created:${original.attemptId}`,
            actor_id: f.agent.id,
            actor_role: 'agent',
            entity_type: 'payment_attempt',
            entity_id: original.attemptId,
          },
        ],
      });
      expect(await f.counts(input.operationKey)).toEqual(completed);
      expect([
        ...(await f.admin`select kind, amount_mkd_minor::text
      from membership_ledger_entries where tenant_id = ${f.tenantId} and sale_id = ${sale.id}`),
      ]).toEqual([{ kind: 'charge', amount_mkd_minor: offer.amountMkdMinor.toString() }]);
      const replacement = await f.checkedCorrection(
        { id: offer.rateId, effective_on: f.today },
        '62.20'
      );
      expect((await f.offer()).rateId).toBe(replacement.id);
      // The caller can discard the first response and retry using only the accepted offer.
      expect(await startPayment(maker(f), input)).toEqual(original);
      expect(
        await startPayment(maker(f), { ...input, amountMkdMinor: input.amountMkdMinor + 100n })
      ).toEqual(refused('conflict'));
      // Neither a retry in the other currency nor a move of the entity reprices the payment.
      const otherCurrency = money.currency === 'EUR' ? 'MKD' : 'EUR';
      const crossed = { ...input, collectionCurrency: otherCurrency };
      expect(await startPayment(maker(f), crossed)).toEqual(refused('conflict'));
      await sellUnder(f, law === 'XK' ? 'MK' : 'XK');
      expect(await startPayment(maker(f), crossed)).toEqual(refused('conflict'));
      expect(await startPayment(maker(f), input)).toEqual(original);
      await setSalePilotSwitchFixture(f.admin, f.tenantId, { enabled: false, revision: 2 });
      expect(await startPayment(maker(f), input)).toEqual(original);
      expect(await effects(f, leadId)).toEqual(snapshot);
      expect(await f.counts(input.operationKey)).toEqual(completed);
    }
  );

  it('takes the whole sale back if the collection currency changed after the quote', async () => {
    const f = await fixture();
    const leadId = await f.lead();
    await f.sellable();
    const input = cash(leadId, await sellUnder(f, 'XK'));
    const unchanged = { lead: 'new', attempts: [], audit: [] };
    for (const law of ['MK', 'AL', 'KS']) {
      await sellUnder(f, law);
      expect(await startPayment(maker(f), input)).toEqual(refused('stale_offer'));
      expect(await f.counts(input.operationKey)).toEqual(absent);
      expect(await effects(f, leadId)).toEqual(unchanged);
    }
    await sellUnder(f, 'XK');
    success(await startPayment(maker(f), input));
    expect(await f.counts(input.operationKey)).toEqual(completed);
  });

  it('refuses invalid amounts and identity, wrong role, tenant and branch, and closed sales', async () => {
    const f = await fixture();
    const foreign = await fixture();
    const leadId = await f.lead();
    const foreignBranchLead = await f.lead(f.agent.id, f.otherBranch);
    const foreignLead = await foreign.lead();
    const input = cash(leadId, await f.sellable());
    expect(
      await startPayment(maker(f), { ...input, amountMkdMinor: input.amountMkdMinor + 100n })
    ).toEqual(refused('invalid'));
    await expect(startPayment(maker(f), { ...input, agentId: f.agent.id })).rejects.toThrow();
    await expect(startPayment(maker(f), { ...input, amountCents: 1 })).rejects.toThrow();
    await expect(startPayment(maker(f, f.staff), input)).rejects.toThrow(
      'authorized agent session'
    );
    expect(await startPayment(maker(f), { ...input, leadId: foreignBranchLead })).toEqual(
      refused('not_found')
    );
    expect(await startPayment(maker(f), { ...input, leadId: foreignLead })).toEqual(
      refused('not_found')
    );
    await setSalePilotSwitchFixture(f.admin, f.tenantId, { enabled: false, revision: 2 });
    await expect(startPayment(maker(f), input)).rejects.toMatchObject({ code: 'CLOSED' });
    expect(await f.counts(input.operationKey)).toEqual(absent);
    const unchanged = { lead: 'new', attempts: [], audit: [] };
    expect(await effects(f, leadId)).toEqual(unchanged);
    expect(await effects(f, foreignBranchLead)).toEqual(unchanged);
    expect(await effects(foreign, foreignLead)).toEqual(unchanged);
  });

  it('rolls back the snapshot, charge, attempt and status if the audit insert is denied', async () => {
    const f = await fixture();
    const leadId = await f.lead();
    const input = { ...cash(leadId, await f.sellable()), operationKey: randomUUID() };
    await f.admin.unsafe(`revoke insert on public.audit_log from "${runtimeRole}"`);
    try {
      await expect(startPayment(maker(f), input)).rejects.toMatchObject({
        cause: { code: '42501' },
      });
    } finally {
      await f.admin.unsafe(`grant insert on public.audit_log to "${runtimeRole}"`);
    }
    expect(await f.counts(input.operationKey)).toEqual(absent);
    expect(await effects(f, leadId)).toEqual({ lead: 'new', attempts: [], audit: [] });
  });
}
