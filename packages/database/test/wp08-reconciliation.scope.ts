import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';

import type { ExchangeRateFixture } from './exchange-rates.fixture';
import { setSalePilotSwitchFixture } from './exchange-rates-sale.fixture';
import { cashRequest } from './wp08-office-cash-close.scope';
import {
  anotherSale,
  issueCash,
  recordHandIn,
  seedPaymentFacts,
  settleCash,
} from './wp08-payment-facts.fixture';
import { actorScope } from './wp08-payment-facts.scope';

async function seedCashDay(fixture: ExchangeRateFixture) {
  const { admin, tenantId } = fixture;
  const facts = await seedPaymentFacts(fixture);
  const { cash, office } = facts;
  const collector = { id: cash.issuer, role: 'staff', branch: office };
  const lead = { id: cash.checker, role: 'tenant_admin', branch: office };
  const finance = { id: randomUUID(), role: 'admin', branch: null };
  await admin`update public."user" set role = ${collector.role}, branch_id = ${office} where id = ${collector.id}`;
  await admin`update public."user" set role = ${lead.role}, branch_id = ${office} where id = ${lead.id}`;
  await admin`insert into public."user"
    (id, tenant_id, name, email, "emailVerified", role, "createdAt", "updatedAt")
    values (${finance.id}, ${tenantId}, 'Fixture finance', ${finance.id + '@example.invalid'},
      true, ${finance.role}, now(), now())`;
  await setSalePilotSwitchFixture(admin, tenantId, { enabled: true, revision: 1 });
  const secondSale = await anotherSale(admin, cash.id);
  const [first] = await actorScope(admin, tenantId, collector, tx => issueCash(tx, facts));
  const [second] = await actorScope(admin, tenantId, collector, tx =>
    issueCash(tx, facts, { saleId: secondSale, number: '0002', fiscal: '0002' })
  );
  assert.ok(first && second);
  const [{ day, amount }] = await actorScope(
    admin,
    tenantId,
    lead,
    tx =>
      tx<{ day: string; amount: string }[]>`select
      (issued_at at time zone 'Europe/Skopje')::date::text as day, amount_mkd_minor::text as amount
      from public.membership_payments where id = ${first.id}`
  );
  const scope = { entity: first.legal_entity_id, office, officeDay: day };

  async function settle(paymentId: string) {
    await actorScope(admin, tenantId, collector, tx => recordHandIn(facts, paymentId, lead.id, tx));
    const settlement = await actorScope(admin, tenantId, lead, tx =>
      settleCash(facts, paymentId, lead.id, tx)
    );
    assert.equal(settlement.count, 1);
  }

  return {
    first,
    second,
    amount,
    settle,
    deposit: (slipNumber: string, minor = amount) =>
      actorScope(admin, tenantId, lead, tx =>
        cashRequest<{ id: string }>(tx, 'deposit', {
          ...scope,
          depositedOn: day,
          bank: 'SYNTHETIC-BANK',
          slipNumber,
          minor,
        })
      ),
    verify: (id: string) =>
      actorScope(admin, tenantId, finance, tx => cashRequest<{ id: string }>(tx, 'verify', { id })),
    reconcile: (paymentId: string, evidence: string) =>
      actorScope(
        admin,
        tenantId,
        lead,
        tx =>
          tx`insert into public.membership_payment_reconciliations
        (tenant_id, legal_entity_id, payment_id, recorded_by, evidence_ref)
        values (${tenantId}, ${scope.entity}, ${paymentId}, ${lead.id}, ${evidence})`
      ),
    reconciliationFacts: () =>
      actorScope(
        admin,
        tenantId,
        lead,
        tx =>
          tx<{ payment_id: string; evidence_ref: string }[]>`select payment_id, evidence_ref
      from public.membership_payment_reconciliations`
      ),
    close: (operationKey: string) =>
      actorScope(admin, tenantId, lead, tx =>
        cashRequest<{ state: string; collected_mkd_minor: string; deposited_mkd_minor: string }>(
          tx,
          'close',
          { ...scope, operationKey }
        )
      ),
    closeItems: () =>
      actorScope(
        admin,
        tenantId,
        lead,
        tx =>
          tx<{ payment_id: string; state: string }[]>`select payment_id, state
      from public.membership_office_cash_close_items where office_id = ${office} and business_date = ${day}::date`
      ),
  };
}

type CashDay = Awaited<ReturnType<typeof seedCashDay>>;

async function match(day: CashDay, paymentId: string, evidence: string) {
  await day.settle(paymentId);
  const [slip] = await day.deposit(evidence);
  assert.deepEqual([...(await day.verify(slip.id))], [slip]);
  assert.equal((await day.reconcile(paymentId, evidence)).count, 1);
  return slip;
}

export async function proveCashReconciliationDay(fixture: ExchangeRateFixture) {
  const day = await seedCashDay(fixture);
  await match(day, day.first.id, 'SLIP/FIRST');
  await match(day, day.second.id, 'SLIP/SECOND');
  const [closed] = await day.close('fully-matched');
  const total = 2n * BigInt(day.amount);
  assert.equal(closed.state, 'closed');
  assert.equal(BigInt(closed.collected_mkd_minor), total);
  assert.equal(BigInt(closed.deposited_mkd_minor), total);
  const items = await day.closeItems();
  assert.equal(items.length, 2);
  assert.deepEqual(
    new Map(items.map(row => [row.payment_id, row.state])),
    new Map([
      [day.first.id, 'verified'],
      [day.second.id, 'verified'],
    ])
  );
  const evidence = await day.reconciliationFacts();
  assert.equal(evidence.length, 2);
  assert.deepEqual(
    new Map(evidence.map(row => [row.payment_id, row.evidence_ref])),
    new Map([
      [day.first.id, 'SLIP/FIRST'],
      [day.second.id, 'SLIP/SECOND'],
    ])
  );
  // A closed and reconciled day is a cash fact only. Read as the scratch owner, as RLS could hide it.
  const periods = await fixture.admin`select id from public.membership_periods
    where tenant_id = ${fixture.tenantId}`;
  assert.deepEqual([...periods], []);
}

export async function proveCashReconciliationExceptions(
  t: TestContext,
  local: ExchangeRateFixture,
  foreign: ExchangeRateFixture
) {
  const day = await seedCashDay(local);
  assert.deepEqual([...(await day.reconciliationFacts())], []);
  const original = await match(day, day.first.id, 'SLIP/PAID');

  await t.test('one payment has no match and leaves the day in variance', async () => {
    await assert.rejects(day.reconcile(day.second.id, 'SLIP/MISSING'), { code: '42501' });
    await day.settle(day.second.id);
    assert.deepEqual(
      [...(await day.reconciliationFacts())],
      [{ payment_id: day.first.id, evidence_ref: 'SLIP/PAID' }]
    );
    const [variance] = await day.close('missing-match');
    assert.equal(variance.state, 'variance');
    assert.equal(BigInt(variance.collected_mkd_minor), 2n * BigInt(day.amount));
    assert.equal(BigInt(variance.deposited_mkd_minor), BigInt(day.amount));
    assert.deepEqual([...(await day.closeItems())], []);
  });

  await t.test('a duplicate match and changed slip replay do not double the cash', async () => {
    await assert.rejects(day.reconcile(day.first.id, 'SLIP/SECOND-MATCH'), {
      code: '23505',
      constraint_name: 'membership_payment_reconciliations_scope_uq',
    });
    assert.deepEqual([...(await day.deposit('SLIP/PAID'))], [original]);
    await assert.rejects(day.deposit('SLIP/PAID', String(2n * BigInt(day.amount))), {
      code: '23505',
      message: 'Membership cash deposit already recorded',
    });
    const [variance] = await day.close('after-duplicate');
    assert.equal(BigInt(variance.deposited_mkd_minor), BigInt(day.amount));
  });

  await t.test('a same-number slip of another tenant belongs to that tenant alone', async () => {
    const other = await seedCashDay(foreign);
    const [slip] = await other.deposit('SLIP/PAID');
    assert.notEqual(slip.id, original.id);
    await assert.rejects(day.verify(slip.id), { code: '42501' });
    assert.deepEqual([...(await other.verify(slip.id))], [slip]);
    const [variance] = await day.close('after-foreign-verification');
    assert.equal(BigInt(variance.deposited_mkd_minor), BigInt(day.amount));
  });

  await t.test(
    'the missing match, duplicate and foreign slip open no membership period',
    async () => {
      // Read from the scratch owner so RLS cannot hide an unintended entitlement.
      const rows = await local.admin`select id from public.membership_periods
      where tenant_id in (${local.tenantId}, ${foreign.tenantId})`;
      assert.deepEqual([...rows], []);
    }
  );
}
