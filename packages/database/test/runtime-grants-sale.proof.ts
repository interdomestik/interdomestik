import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { seedSaleParties } from '../../domain-membership-billing/src/test/__tests__/individual-sales/individual-sale-parties.test-support';
import { withDomainPools } from './claim-correspondence-domain.fixture';
import { setSalePilotSwitchFixture } from './exchange-rates-sale.fixture';
import { asTenant } from './runtime-grants-restricted.proof';

export async function proveRuntimeIndividualSale(admin: postgres.Sql, login: postgres.Sql) {
  const { member, owner, tenantId, legalEntityId } = await seedSaleParties(admin);
  await setSalePilotSwitchFixture(admin, tenantId, { enabled: true, revision: 1 });
  const [{ today, book }] = await admin<{ today: string; book: string }[]>`
    select (statement_timestamp() at time zone 'Europe/Skopje')::date::text as today,
      id as book from exchange_rate_books where tenant_id = ${tenantId} and base = 'EUR' and quote = 'MKD'`;
  const planId = randomUUID();
  await admin`insert into membership_plans (id, tenant_id, name, tier, interval, currency, price, is_active, updated_at)
    values (${planId}, ${tenantId}, 'Synthetic plan', 'basic', 'year', 'EUR', '10.00', true, now())`;
  await asTenant(admin, tenantId, async tx => {
    await tx`insert into exchange_rate_verification_limits (tenant_id, max_age_seconds)
      values (${tenantId}, 86400)`;
    await tx`insert into exchange_rate_check_windows
        (id, tenant_id, book_id, effective_on, opens_at, deadline_at, approval_ref)
      values (${randomUUID()}, ${tenantId}, ${book}, ${today}::date,
        ${today}::date::timestamp at time zone 'Europe/Skopje',
        (${today}::date + 1)::timestamp at time zone 'Europe/Skopje', 'fixture/runtime-grants')`;
  });

  const operationKey = randomUUID();
  await withDomainPools(admin, login, async () => {
    const port = await import('../../domain-membership-billing/src/payment-port');
    assert.ok(
      (await port.publishPlanVersion(owner.authority, { planId, legalEntityId }, owner)).ok
    );
    const rate = await port.recordExchangeRate(
      owner.authority,
      {
        base: 'EUR',
        quote: 'MKD',
        rate: '61.50',
        effectiveOn: today,
      },
      owner
    );
    assert.ok(rate.ok);
    const check = await port.beginRateCheck(
      owner.authority,
      { legalEntityId, operationKey: randomUUID() },
      owner
    );
    assert.ok(check.ok);
    assert.ok(
      (
        await port.recordRateVerification(
          owner.authority,
          {
            legalEntityId,
            operationKey: randomUUID(),
            observedRate: '61.50',
            rateId: rate.rate.id,
            checkId: check.check.id,
            sourceRef: 'fixture/runtime-grants',
          },
          owner
        )
      ).ok
    );
    const quote = await port.getSaleOffer(owner.authority, { planId }, owner);
    assert.ok(quote.ok);
    const sale = await port.recordSale(
      owner.authority,
      {
        buyer: { memberUserId: member.id },
        planVersionId: quote.offer.planVersionId,
        rateId: quote.offer.rateId,
        termsVersion: quote.offer.termsVersion,
        amountMkdMinor: quote.offer.amountMkdMinor,
        channel: 'cash',
        operationKey,
      },
      owner
    );
    assert.ok(sale.ok, 'the real runtime can insert and record an individual sale');
  });

  assert.deepEqual(
    [
      ...(await admin`select s.tenant_id, s.member_user_id, e.kind
    from membership_sales s join membership_ledger_entries e
      on e.tenant_id = s.tenant_id and e.sale_id = s.id
    where s.operation_key = ${operationKey}`),
    ],
    [{ tenant_id: tenantId, member_user_id: member.id, kind: 'charge' }]
  );
}
