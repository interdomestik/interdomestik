import assert from 'node:assert/strict';

import { signal, waitForLockWaiters, type ExchangeRateFixture } from './exchange-rates.fixture';
import {
  anotherSale,
  issueInvoice,
  recordStatementForInvoice,
  settleBank,
  type seedPaymentFacts,
} from './wp08-payment-facts.fixture';
import { actorScope } from './wp08-payment-facts.scope';

export async function proveBankReversalRace(
  fixture: ExchangeRateFixture,
  payment: Awaited<ReturnType<typeof seedPaymentFacts>>,
  reversalFirst: boolean
) {
  const { admin, peer, withoutBook } = fixture;
  const tenant = withoutBook.tenantId;
  const issuer = { id: payment.bank.issuer, role: 'tenant_admin', branch: null };
  const verifier = { id: payment.bank.checker, role: 'admin', branch: null };
  const sequence = reversalFirst ? '002' : '003';
  const reference = `BANK-${sequence}`;
  const transaction = `ITEM-${sequence}`;
  const saleId = await anotherSale(admin, payment.bank.id);
  const [invoice] = await actorScope(admin, tenant, issuer, tx =>
    issueInvoice(payment, { saleId, number: sequence, reference, db: tx })
  );
  const [credit] = await actorScope(admin, tenant, issuer, tx =>
    recordStatementForInvoice(tx, payment, invoice.id, { transaction })
  );

  const committedWork = signal();
  const release = signal();
  let blocker = 0;
  const held = actorScope(admin, tenant, reversalFirst ? issuer : verifier, async tx => {
    const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
    blocker = pid;
    if (reversalFirst) {
      await recordStatementForInvoice(tx, payment, invoice.id, {
        transaction: `REVERSE-${sequence}`,
        reverses: credit.id,
      });
    } else {
      assert.equal(
        (await settleBank(payment, invoice.id, reference, tx, { statement: transaction })).count,
        1
      );
    }
    committedWork.resolve();
    await release.promise;
  });

  let contender: Promise<unknown> | undefined;
  try {
    await Promise.race([committedWork.promise, held]);
    if (reversalFirst) {
      contender = assert.rejects(
        actorScope(peer, tenant, verifier, tx =>
          settleBank(payment, invoice.id, reference, tx, { statement: transaction })
        ),
        { code: '23514', constraint_name: 'membership_bank_settlement_credit_guard' }
      );
    } else {
      contender = actorScope(peer, tenant, issuer, tx =>
        recordStatementForInvoice(tx, payment, invoice.id, {
          transaction: `REVERSE-${sequence}`,
          reverses: credit.id,
        })
      );
    }
    await Promise.race([
      waitForLockWaiters(peer, blocker, 1),
      contender.then(() =>
        assert.fail('The contender finished before the credit lock was released')
      ),
    ]);
    release.resolve();
    await held;
    await contender;
    const [{ settlements, reversals }] = await admin`
      select (select count(*)::int from public.membership_payment_settlements where payment_id = ${invoice.id}) as settlements,
        (select count(*)::int from public.membership_bank_statement_items where reverses_item_id = ${credit.id}) as reversals
    `;
    assert.equal(settlements, reversalFirst ? 0 : 1);
    assert.equal(reversals, 1);
  } finally {
    release.resolve();
    await Promise.allSettled([held, contender]);
  }
}
