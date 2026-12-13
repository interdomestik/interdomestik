import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';

import { setSalePilotSwitchFixture } from './exchange-rates-sale.fixture';
import type postgres from 'postgres';

import { restricted, type ExchangeRateFixture } from './exchange-rates.fixture';
import {
  closeCash,
  issueCash,
  issueInvoice,
  recordHandIn,
  recordStatementForInvoice,
  seedPaymentFacts,
  settleBank,
  settleCash,
} from './wp08-payment-facts.fixture';
import { paymentFactTables } from './wp08-payment-facts.tables';

type Principal = Readonly<{ id: string; role: string; branch: string | null }>;

export function actorScope<T>(
  admin: postgres.Sql,
  tenant: string,
  actor: Principal,
  run: (tx: postgres.TransactionSql) => Promise<T>,
  home = tenant
) {
  return restricted(
    admin,
    tenant,
    async tx => {
      await tx`
      select set_config('app.current_actor_id', ${actor.id}, true),
        set_config('app.current_actor_role', ${actor.role}, true),
        set_config('app.current_actor_branch_id', ${actor.branch ?? ''}, true)
    `;
      return run(tx);
    },
    undefined,
    'read committed',
    { homeTenant: home }
  );
}

async function assertPaymentAcl(admin: postgres.Sql | postgres.TransactionSql, role: string) {
  const rows = await admin`
    select c.relname, c.relrowsecurity and c.relforcerowsecurity as forced,
      has_table_privilege(${role}, c.oid, 'SELECT') as can_read,
      has_table_privilege(${role}, c.oid, 'INSERT') as can_insert,
      has_any_column_privilege(${role}, c.oid, 'INSERT') as can_insert_column,
      has_table_privilege(${role}, c.oid, 'UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') as can_other,
      has_any_column_privilege(${role}, c.oid, 'UPDATE,REFERENCES') as can_other_col
    from pg_catalog.pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relname = any(${[...paymentFactTables]}::text[])
  `;
  assert.equal(rows.length, paymentFactTables.length);
  for (const row of rows) {
    assert.deepEqual(row, {
      relname: row.relname,
      forced: true,
      can_read: true,
      can_insert: false,
      can_insert_column: !String(row.relname).startsWith('membership_office_cash_close'),
      can_other: false,
      can_other_col: false,
    });
  }
}

export async function proveOfficePaymentScope(test: TestContext, fixture: ExchangeRateFixture) {
  const { admin, tenantId, otherTenant, withoutBook } = fixture;
  const f = await seedPaymentFacts(fixture);
  const collector = { id: f.cash.issuer, role: 'staff', branch: f.office };
  const lead = { id: f.cash.checker, role: 'tenant_admin', branch: f.office };
  const finance = { id: f.bank.checker, role: 'admin', branch: null };
  const issuer = { id: f.bank.issuer, role: 'tenant_admin', branch: null };
  const accessDenied = { code: '42501' };

  await admin`update public."user" set role = 'staff', branch_id = ${f.office} where id = ${collector.id}`;
  await admin`update public."user" set role = 'tenant_admin', branch_id = ${f.office} where id = ${lead.id}`;
  await admin`update public."user" set role = 'admin' where id = ${finance.id}`;
  await admin`update public."user" set role = 'tenant_admin' where id = ${issuer.id}`;

  await test.test('existing and fresh roles receive SELECT and scoped column INSERT', async () => {
    await assertPaymentAcl(admin, 'interdomestik_runtime_rls');
    const fresh = 'interdomestik_e2e_runtime_wp08' + randomUUID().replaceAll('-', '').slice(0, 10);
    await admin.begin(async tx => {
      await tx`create role ${tx(fresh)} NOLOGIN NOSUPERUSER NOBYPASSRLS`;
      await tx`select public.interdomestik_apply_runtime_grants(${fresh}::name)`;
      await assertPaymentAcl(tx, fresh);
      await tx`drop owned by ${tx(fresh)}`;
      await tx`drop role ${tx(fresh)}`;
    });
  });

  let payment = '';
  await test.test('closed sales and a different office prevent collection', async () => {
    await setSalePilotSwitchFixture(admin, tenantId, { enabled: false, revision: 1 });
    await assert.rejects(
      actorScope(admin, tenantId, collector, tx => issueCash(tx, f)),
      accessDenied
    );
    await setSalePilotSwitchFixture(admin, tenantId, { enabled: true, revision: 1 });
    await setSalePilotSwitchFixture(admin, withoutBook.tenantId, { enabled: true, revision: 1 });
    await assert.rejects(
      actorScope(admin, tenantId, { ...collector, branch: null }, tx => issueCash(tx, f)),
      accessDenied
    );
    const [row] = await actorScope(admin, tenantId, collector, tx => issueCash(tx, f));
    assert.ok(row);
    payment = row.id;
    const rows = await actorScope(
      admin,
      otherTenant,
      lead,
      tx => tx`select id from public.membership_payments where id = ${payment}`
    );
    assert.deepEqual([...rows], []);
    const foreign = await actorScope(
      admin,
      tenantId,
      collector,
      tx => tx`select id from public.membership_payments where id = ${payment}`,
      otherTenant
    );
    assert.deepEqual([...foreign], []);
  });

  await test.test('cash hand-in requires own collection and a current office lead', async () => {
    assert.ok(payment);
    await assert.rejects(
      actorScope(admin, tenantId, lead, tx => recordHandIn(f, payment, lead.id, tx)),
      accessDenied
    );
    await admin`update public."user" set role = 'branch_manager' where id = ${lead.id}`;
    await assert.rejects(
      actorScope(admin, tenantId, collector, tx => recordHandIn(f, payment, lead.id, tx)),
      accessDenied
    );
    await admin`update public."user" set role = 'tenant_admin' where id = ${lead.id}`;
    await actorScope(admin, tenantId, collector, tx => recordHandIn(f, payment, lead.id, tx));
  });

  await test.test(
    'finance verifies a handed-in receipt, with self-verification and direct close refused',
    async () => {
      assert.ok(payment);
      const otherOffice = randomUUID();
      await admin`insert into public.branches (id, tenant_id, name, slug)
      values (${otherOffice}, ${tenantId}, 'Other office', ${otherOffice})`;
      await admin`update public."user" set branch_id = ${otherOffice} where id = ${lead.id}`;
      const otherOfficeRows = await actorScope(
        admin,
        tenantId,
        { ...lead, branch: otherOffice },
        tx => tx`select id from public.membership_payments where id = ${payment}`
      );
      assert.deepEqual([...otherOfficeRows], []);
      await admin`update public."user" set branch_id = ${f.office} where id = ${lead.id}`;
      await admin`update public."user" set role = 'tenant_admin' where id = ${collector.id}`;
      await assert.rejects(
        actorScope(admin, tenantId, { ...collector, role: 'tenant_admin' }, tx =>
          settleCash(f, payment, collector.id, tx)
        ),
        accessDenied
      );
      assert.equal(
        (await actorScope(admin, tenantId, lead, tx => settleCash(f, payment, lead.id, tx))).count,
        1
      );
      await assert.rejects(
        actorScope(admin, tenantId, lead, tx => closeCash(tx, f, payment)),
        accessDenied
      );
      await assert.rejects(
        actorScope(
          admin,
          tenantId,
          lead,
          tx => tx`
      insert into public.membership_payment_settlements
        (tenant_id, legal_entity_id, payment_id, amount_mkd_minor, channel,
         issuer_id, verifier_id, verified_at, cash_hand_in_payment_id)
      select tenant_id, legal_entity_id, id, amount_mkd_minor, channel,
        issuer_id, ${lead.id}, clock_timestamp() + interval '1 year', id
      from public.membership_payments where id = ${payment}
    `
        ),
        accessDenied
      );
    }
  );

  await test.test('bank entry is immutable and a different administrator verifies it', async () => {
    const scope = withoutBook.tenantId;
    const [invoice] = await actorScope(admin, scope, issuer, tx => issueInvoice(f, { db: tx }));
    assert.ok(invoice);
    const evidenceDenied = {
      code: '23514',
      constraint_name: 'membership_bank_settlement_credit_guard',
    };
    await assert.rejects(
      actorScope(admin, scope, finance, tx => settleBank(f, invoice.id, 'BANK-01', tx)),
      evidenceDenied
    );
    const [item] = await actorScope(admin, scope, issuer, tx =>
      recordStatementForInvoice(tx, f, invoice.id)
    );
    assert.ok(item);
    await assert.rejects(
      actorScope(admin, scope, issuer, tx => recordStatementForInvoice(tx, f, invoice.id)),
      { code: '23505', constraint_name: 'membership_bank_statement_items_transaction_uq' }
    );
    await assert.rejects(
      actorScope(admin, scope, issuer, tx =>
        settleBank(f, invoice.id, 'BANK-01', tx, { verifier: issuer.id })
      ),
      evidenceDenied
    );
    const foreign = await actorScope(
      admin,
      tenantId,
      lead,
      tx => tx`select id from public.membership_bank_statement_items where id = ${item.id}`
    );
    assert.deepEqual([...foreign], []);
    assert.equal(
      (await actorScope(admin, scope, finance, tx => settleBank(f, invoice.id, 'BANK-01', tx)))
        .count,
      1
    );
    const [reversal] = await actorScope(admin, scope, issuer, tx =>
      recordStatementForInvoice(tx, f, invoice.id, {
        transaction: 'REVERSAL-01',
        reverses: item.id,
      })
    );
    assert.ok(reversal);
    await assert.rejects(
      actorScope(admin, scope, issuer, tx =>
        recordStatementForInvoice(tx, f, invoice.id, {
          transaction: 'REVERSAL-02',
          reverses: item.id,
        })
      ),
      { code: '23505', constraint_name: 'membership_bank_statement_items_reversal_uq' }
    );
    await assert.rejects(
      actorScope(admin, scope, finance, tx => settleBank(f, invoice.id, 'BANK-01', tx)),
      evidenceDenied
    );
    const [{ count }] = await admin`select count(*)::int as count from public.membership_periods`;
    assert.equal(count, 0);
  });
  await test.test('verification and reversal serialize in both directions', async () => {
    const { proveBankReversalRace } = await import('./wp08-bank-reversal.fixture');
    await proveBankReversalRace(fixture, f, true);
    await proveBankReversalRace(fixture, f, false);
  });
}
