import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';

import {
  createExchangeRateFixture,
  scratchServerMissing,
  withPaymentPortDatabase,
  type ExchangeRateFixture,
} from './exchange-rates.fixture';
import { proveOfficeCashClose } from './wp08-office-cash-close.scope';
import {
  proveCashReconciliationDay,
  proveCashReconciliationExceptions,
} from './wp08-reconciliation.scope';
import {
  anotherSale,
  closeCash,
  issueCash,
  issueInvoice,
  reconcile,
  recordHandIn,
  recordStatementForInvoice,
  seedPaymentFacts,
  settleBank,
  settleCash,
} from './wp08-payment-facts.fixture';
import { actorScope, proveOfficePaymentScope } from './wp08-payment-facts.scope';

test('WP-08 restricted payment facts', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withPaymentPortDatabase(async database => {
    await t.test('payment relations protect and constrain synthetic facts', async scope => {
      await provePaymentConstraints(scope, await createExchangeRateFixture(database));
    });
    await t.test('restricted office and finance scope', async scope => {
      await proveOfficePaymentScope(scope, await createExchangeRateFixture(database));
    });
    await t.test('cash closes against separately verified deposits', async scope => {
      await proveOfficeCashClose(scope, await createExchangeRateFixture(database));
    });
    await t.test(
      'all receipts in the cash close have matching reconciliation evidence',
      async () => {
        await proveCashReconciliationDay(await createExchangeRateFixture(database));
      }
    );
    await t.test('cash reconciliation exceptions', async scope => {
      const office = await createExchangeRateFixture(database);
      const foreign = await createExchangeRateFixture(database);
      await proveCashReconciliationExceptions(scope, office, foreign);
    });
  });
});

async function provePaymentConstraints(t: TestContext, fixture: ExchangeRateFixture) {
  const { admin, otherTenant, peer, withoutBook } = fixture;
  const f = await seedPaymentFacts(fixture);

  let cashId = '';
  await t.test(
    'cash is bound to its sale and a concurrent duplicate cannot issue again',
    async () => {
      const [other] = await admin<{ id: string }[]>`
        insert into public.legal_entities (id, tenant_id, legal_name, country_code)
        values (${randomUUID()}, ${otherTenant}, 'Other entity', 'MK') returning id
      `;
      await assert.rejects(issueCash(admin, f, { entity: other.id }), {
        code: '23503',
        constraint_name: 'membership_payments_sale_fk',
      });
      await assert.rejects(issueCash(admin, f, { amount: '1' }), {
        code: '23503',
        constraint_name: 'membership_payments_sale_fk',
      });
      await assert.rejects(issueCash(admin, f, { actor: randomUUID() }), {
        code: '23503',
        constraint_name: 'membership_payments_issuer_fk',
      });
      const attempts = await Promise.allSettled([
        issueCash(admin, f),
        issueCash(peer, f, { number: '0002', fiscal: '0002' }),
      ]);
      const [first, second] = attempts;
      const success = first.status === 'fulfilled' ? first : second;
      const refusal = first.status === 'rejected' ? first : second;
      assert.ok(success.status === 'fulfilled' && refusal.status === 'rejected');
      assert.ok(refusal.reason instanceof Error);
      assert.match(refusal.reason.message, /membership_payments_sale_uq/u);
      [{ id: cashId }] = success.value;
    }
  );

  await t.test(
    'different sales cannot reuse a receipt or fiscal number in its series',
    async () => {
      const [issued] = await admin<{ document_number: string; fiscal_number: string }[]>`
        select document_number, fiscal_number from public.membership_payments where id = ${cashId}
      `;
      const saleId = await anotherSale(admin, f.cash.id);
      await assert.rejects(
        issueCash(admin, f, { saleId, number: issued.document_number, fiscal: '0010' }),
        {
          code: '23505',
          constraint_name: 'membership_payments_number_uq',
        }
      );
      await assert.rejects(
        issueCash(admin, f, { saleId, number: '0010', fiscal: issued.fiscal_number }),
        {
          code: '23505',
          constraint_name: 'membership_payments_fiscal_uq',
        }
      );
    }
  );

  await t.test('an office close balances and rolls back with its outstanding receipt', async () => {
    await assert.rejects(
      admin.begin(tx => closeCash(tx, f, cashId, 1)),
      {
        code: '23514',
        constraint_name: 'membership_office_cash_closes_facts_ck',
      }
    );
    const rollback = new Error('fixture close rolled back');
    await assert.rejects(
      admin.begin(async tx => {
        await closeCash(tx, f, cashId);
        throw rollback;
      }),
      rollback
    );
    const [counts] = await admin`select
        (select count(*)::int from public.membership_office_cash_closes) as closes,
        (select count(*)::int from public.membership_office_cash_close_items) as items`;
    assert.deepEqual(counts, { closes: 0, items: 0 });
    await admin.begin(tx => closeCash(tx, f, cashId));
    await assert.rejects(
      admin.begin(tx => closeCash(tx, f, cashId)),
      {
        code: '23505',
        constraint_name: 'membership_office_cash_closes_scope_uq',
      }
    );
  });

  await t.test('cash requires hand-in and a distinct verifier before reconciliation', async () => {
    await assert.rejects(settleCash(f, cashId), {
      code: '23503',
      constraint_name: 'membership_payment_settlements_cash_fk',
    });
    await assert.rejects(reconcile(f, cashId), {
      code: '23503',
      constraint_name: 'membership_payment_reconciliations_settlement_fk',
    });
    await recordHandIn(f, cashId);
    await assert.rejects(settleCash(f, cashId, f.cash.issuer), {
      code: '23514',
      constraint_name: 'membership_payment_settlements_actor_ck',
    });
    assert.equal((await settleCash(f, cashId)).count, 1);
    assert.equal((await reconcile(f, cashId)).count, 1);
  });

  await t.test(
    'bank settlement binds the stored reference and leaves membership periods unchanged',
    async () => {
      const [{ id: bankId }] = await issueInvoice(f);
      await admin`update public."user" set role = 'tenant_admin' where id = ${f.bank.issuer}`;
      await actorScope(
        admin,
        withoutBook.tenantId,
        { id: f.bank.issuer, role: 'tenant_admin', branch: null },
        tx => recordStatementForInvoice(tx, f, bankId)
      );

      await assert.rejects(settleBank(f, bankId, 'INCORRECT'), {
        code: '23503',
        constraint_name: 'membership_payment_settlements_invoice_fk',
      });
      assert.equal((await settleBank(f, bankId, 'BANK-01')).count, 1);
      const saleId = await anotherSale(admin, f.bank.id);
      await assert.rejects(issueInvoice(f, { saleId, number: '0002' }), {
        code: '23505',
        constraint_name: 'membership_payments_transfer_reference_uq',
      });
      const [{ id: secondInvoice }] = await issueInvoice(f, {
        saleId,
        number: '0002',
        reference: 'BANK-02',
      });
      await assert.rejects(settleBank(f, secondInvoice, 'BANK-02'), {
        code: '23514',
        constraint_name: 'membership_bank_settlement_credit_guard',
      });
      const [counts] = await admin`select
        (select count(*)::int from public.membership_periods) as periods,
        (select count(*)::int from public.membership_ledger_entries) as charges`;
      assert.deepEqual(counts, { periods: 0, charges: 4 });
    }
  );
}
