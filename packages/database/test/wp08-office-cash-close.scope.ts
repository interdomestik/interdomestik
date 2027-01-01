import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import type postgres from 'postgres';

import { signal, waitForLockWaiters, type ExchangeRateFixture } from './exchange-rates.fixture';
import { setSalePilotSwitchFixture } from './exchange-rates-sale.fixture';
import { anotherSale, issueCash, seedPaymentFacts } from './wp08-payment-facts.fixture';
import { actorScope } from './wp08-payment-facts.scope';

export async function proveOfficeCashClose(t: TestContext, fixture: ExchangeRateFixture) {
  const { admin, peer, tenantId, otherTenant } = fixture;
  const f = await seedPaymentFacts(fixture);
  const collector = { id: f.cash.issuer, role: 'staff', branch: f.office };
  const lead = { id: f.cash.checker, role: 'tenant_admin', branch: f.office };
  const checker = { id: randomUUID(), role: 'admin', branch: null };
  const foreignOffice = randomUUID();
  const otherEntity = randomUUID();
  await admin`insert into public.branches (id, tenant_id, name, slug)
      values (${foreignOffice}, ${tenantId}, 'Other fixture office', ${foreignOffice})`;
  await admin`insert into public.legal_entities (id, tenant_id, legal_name, country_code)
      values (${otherEntity}, ${tenantId}, 'Other fixture entity', 'MK')`;
  await admin`insert into public."user"
      (id, tenant_id, name, email, "emailVerified", role, "createdAt", "updatedAt")
      values (${checker.id}, ${tenantId}, 'Fixture verifier', ${checker.id + '@example.invalid'},
        true, ${checker.role}, now(), now())`;
  await admin`update public."user" set role = 'staff', branch_id = ${f.office}
      where id = ${collector.id}`;
  await admin`update public."user" set role = 'tenant_admin', branch_id = ${f.office}
      where id = ${lead.id}`;
  await setSalePilotSwitchFixture(admin, tenantId, { enabled: true, revision: 1 });
  const [payment] = await actorScope(admin, tenantId, collector, tx => issueCash(tx, f));
  const [fact] = await admin<{ day: string; amount: string }[]>`
      select (issued_at at time zone 'Europe/Skopje')::date::text as day, amount_mkd_minor::text as amount
      from public.membership_payments where id = ${payment.id}`;
  await setSalePilotSwitchFixture(admin, tenantId, { enabled: false, revision: 2 });
  const scoped = { entity: payment.legal_entity_id, office: f.office, officeDay: fact.day };
  const close = (operationKey: string, client = admin) =>
    actorScope(client, tenantId, lead, tx =>
      cashRequest<{ state: string; deposited_mkd_minor: string; collected_mkd_minor: string }>(
        tx,
        'close',
        { ...scoped, operationKey }
      )
    );
  const verify = (actor: typeof checker | typeof lead, id: string) =>
    actorScope(admin, tenantId, actor, tx => cashRequest(tx, 'verify', { id }));
  const recordSlip = (number: string, amount: string, entity = payment.legal_entity_id) =>
    actorScope(admin, tenantId, lead, tx =>
      cashRequest<{ id: string }>(tx, 'deposit', {
        ...scoped,
        entity,
        depositedOn: fact.day,
        bank: 'SYNTHETIC-BANK',
        slipNumber: number,
        minor: amount,
      })
    );
  const reverseSlip = (number: string, id: string) =>
    actorScope(admin, tenantId, lead, tx =>
      cashRequest<{ id: string }>(tx, 'deposit', { slipNumber: number, reversesId: id })
    );
  await assert.rejects(
    actorScope(
      admin,
      tenantId,
      lead,
      tx => tx`select public.close_membership_office_cash(
        ${payment.legal_entity_id}, ${f.office}, ${fact.day}::date, 'direct'
      )`
    ),
    { code: '42501' }
  );
  await proveCleanupRollback(admin, () => close('forced-cleanup-failure'));
  const [variance] = await close('under');
  assert.equal(variance.state, 'variance');
  assert.equal(String(variance.collected_mkd_minor), fact.amount);
  assert.equal(String(variance.deposited_mkd_minor), '0');
  const [unclosed] =
    await admin`select count(*)::int as total from public.membership_office_cash_closes
        where tenant_id = ${tenantId}`;
  assert.equal(unclosed.total, 0);

  await assert.rejects(
    actorScope(admin, tenantId, lead, tx =>
      cashRequest(tx, 'close', {
        ...scoped,
        entity: otherEntity,
        operationKey: 'wrong-entity',
      })
    ),
    { code: '42501' }
  );
  const [mistake] = await recordSlip('SLIP/ERROR', '100', otherEntity);
  // Deposit facts are private to the cash capability. Observe its writes from the fixture owner.
  const readMistake = () =>
    admin`select to_jsonb(d) as fact from public.membership_cash_deposits d where d.id = ${mistake.id}`;
  const [original] = await readMistake();
  assert.ok(original);
  const replaceMistake = () =>
    actorScope(admin, tenantId, lead, tx =>
      cashRequest<{ id: string }>(tx, 'deposit', {
        ...scoped,
        depositedOn: fact.day,
        minor: fact.amount,
        replacesId: mistake.id,
      })
    );
  await assert.rejects(replaceMistake(), { code: '23514' });
  const [cancellation] = await reverseSlip('REV/ERROR', mistake.id);
  await assert.rejects(verify(checker, mistake.id), { code: '23514' });
  await verify(checker, cancellation.id);

  const [deposit] = await replaceMistake();
  assert.deepEqual([...(await replaceMistake())], [deposit]);
  const [replacement] = await admin`
      select slip_number, replaces_id, legal_entity_id from public.membership_cash_deposits
      where id = ${deposit.id}`;
  assert.deepEqual(replacement, {
    slip_number: 'SLIP/ERROR',
    replaces_id: mistake.id,
    legal_entity_id: payment.legal_entity_id,
  });
  await t.test(
    'correction preserves the original deposit and appends a linked cancellation',
    async () => {
      assert.deepEqual([...(await readMistake())], [original]);
      const [row] = await admin`select reverses_id from public.membership_cash_deposits
        where id = ${cancellation.id}`;
      assert.deepEqual(row, { reverses_id: mistake.id });
    }
  );
  await assert.rejects(verify(lead, deposit.id), { code: '42501' });
  await assert.rejects(
    actorScope(admin, otherTenant, checker, tx => cashRequest(tx, 'verify', { id: deposit.id })),
    { code: '42501' }
  );
  await assert.rejects(
    actorScope(admin, tenantId, lead, tx =>
      cashRequest(tx, 'close', {
        ...scoped,
        office: foreignOffice,
        operationKey: 'wrong-office',
      })
    ),
    { code: '42501' }
  );
  await verify(checker, deposit.id);
  await verify(checker, deposit.id);
  const [tooMuch] = await recordSlip('SLIP/OVER', '100');
  await verify(checker, tooMuch.id);
  const [surplus] = await close('over');
  assert.equal(surplus.state, 'variance');
  assert.equal(BigInt(surplus.deposited_mkd_minor), BigInt(fact.amount) + 100n);
  const [correction] = await reverseSlip('REV/OVER', tooMuch.id);
  const [closed] = await afterVerification(admin, peer, tenantId, checker, correction.id, () =>
    close('balanced', peer)
  );
  assert.equal(closed.state, 'closed');
  assert.equal(String(closed.deposited_mkd_minor), fact.amount);
  assert.deepEqual([...(await close('balanced'))], [closed]);
  assert.deepEqual([...(await close('under'))], [variance]);
  const [items] =
    await admin`select payment_id, state from public.membership_office_cash_close_items
        where tenant_id = ${tenantId}`;
  assert.deepEqual(items, { payment_id: payment.id, state: 'collected' });

  const another = await anotherSale(admin, f.cash.id);
  await assert.rejects(
    actorScope(admin, tenantId, collector, tx =>
      issueCash(tx, f, { saleId: another, number: '0002', fiscal: '0002' })
    ),
    { code: '23514', message: 'Membership cash day has closed' }
  );
  const [audit] = await admin`
      select count(*)::int as count from public.audit_log
      where tenant_id = ${tenantId} and action in (
        'membership.cash_deposit_recorded', 'membership.cash_deposit_verified',
        'membership.cash_close_variance', 'membership.cash_close_completed'
      )`;
  assert.equal(audit.count, 12);
  const [requests] =
    await admin`select count(*)::int as total from public.membership_cash_office_requests`;
  assert.equal(requests.total, 0);
  const periods =
    await admin`select id from public.membership_periods where tenant_id = ${tenantId}`;
  assert.deepEqual([...periods], []);
}

async function proveCleanupRollback(admin: postgres.Sql, request: () => Promise<unknown>) {
  await admin.unsafe(`
    create function public.wp08_test_clear_actor() returns trigger language plpgsql as $$
    begin perform set_config('app.current_actor_id', '', true); return null; end;
    $$;
    create trigger aaa_wp08_test_clear_actor after insert on public.membership_cash_office_requests
    for each row execute function public.wp08_test_clear_actor();
  `);
  try {
    await assert.rejects(request(), {
      code: '23514',
      message: 'Membership cash receipt cleanup failed',
    });
  } finally {
    await admin.unsafe(`
      drop trigger aaa_wp08_test_clear_actor on public.membership_cash_office_requests;
      drop function public.wp08_test_clear_actor();
    `);
  }
}

async function afterVerification<Result>(
  admin: postgres.Sql,
  peer: postgres.Sql,
  tenantId: string,
  actor: { id: string; role: string; branch: string | null },
  correctionId: string,
  close: () => Promise<Result>
) {
  const locked = signal();
  const release = signal();
  let blocker = 0;
  const held = actorScope(admin, tenantId, actor, async tx => {
    const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
    blocker = pid;
    await cashRequest(tx, 'verify', { id: correctionId });
    locked.resolve();
    await release.promise;
  });

  let pending: Promise<Result> | undefined;
  try {
    await Promise.race([locked.promise, held]);
    pending = close();
    await Promise.race([
      waitForLockWaiters(peer, blocker, 1),
      pending.then(() => assert.fail('Office closed before the deposit lock was released')),
    ]);
    release.resolve();
    await held;
    return await pending;
  } finally {
    release.resolve();
    await Promise.allSettled([held, pending]);
  }
}

export async function cashRequest<Result extends Record<string, unknown>>(
  tx: postgres.TransactionSql,
  operation: 'deposit' | 'verify' | 'close',
  input: Record<string, unknown>
) {
  const [row] = await tx<{ result: Result }[]>`
    insert into public.membership_cash_office_requests (tenant_id, actor_id, operation, input)
    values (current_setting('app.current_tenant_id'), current_setting('app.current_actor_id'),
      ${operation}, ${JSON.stringify(input)}::text::jsonb)
    returning result
  `;
  return [row.result] as const;
}
