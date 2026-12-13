import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { seedRateLinkedSale } from './exchange-rates-sale.fixture';
import type { ExchangeRateFixture } from './exchange-rates.fixture';

async function seedSale(
  fixture: ExchangeRateFixture,
  channel: 'cash' | 'bank_transfer',
  office: string | null = null
) {
  const { admin, tenantId, actor } = fixture;
  await fixture.createEntity(admin, tenantId);
  const [{ id: bookId }] = await admin<{ id: string }[]>`
    select id from public.exchange_rate_books where tenant_id = ${tenantId}
  `;
  const sale = await seedRateLinkedSale(fixture, bookId, channel, office);
  const checker = randomUUID();
  await admin`insert into public."user" (id, tenant_id, name, email, "emailVerified", role, "createdAt", "updatedAt")
    values (${checker}, ${tenantId}, 'Fixture checker', ${checker + '@example.invalid'}, true, 'staff', now(), now())`;
  return { id: sale.id, issuer: actor.id, checker };
}

export async function seedPaymentFacts(fixture: ExchangeRateFixture) {
  const { admin, tenantId, withoutBook } = fixture;
  const office = randomUUID();
  await admin`insert into public.branches (id, tenant_id, name, slug)
    values (${office}, ${tenantId}, 'Fixture office', ${office})`;
  const cash = await seedSale(fixture, 'cash', office);
  const bank = await seedSale(
    { ...fixture, tenantId: withoutBook.tenantId, actor: withoutBook },
    'bank_transfer'
  );
  const account = 'SYNTHETIC-ACCOUNT';
  await admin`insert into public.membership_bank_accounts (tenant_id, legal_entity_id, account_ref)
    select tenant_id, legal_entity_id, ${account} from public.membership_sales where id = ${bank.id}`;
  return { admin, office, cash, bank, account };
}

type Fixture = Awaited<ReturnType<typeof seedPaymentFacts>>;
type Connection = postgres.Sql | postgres.TransactionSql;

export async function anotherSale(db: postgres.Sql, originalSaleId: string) {
  const id = randomUUID();
  const operation = randomUUID();
  await db.begin(async tx => {
    const [sale] = await tx<{ tenant_id: string; request_hash: string }[]>`
      select tenant_id, request_hash from public.membership_sales where id = ${originalSaleId}
    `;
    assert.ok(sale);
    await tx`select set_config('app.current_tenant_id', ${sale.tenant_id}, true),
      set_config('app.current_access_tenant_id', ${sale.tenant_id}, true)`;
    await tx`insert into public.membership_sale_claims (tenant_id, operation_key, request_hash, claimed_at)
      values (${sale.tenant_id}, ${operation}, ${sale.request_hash}, clock_timestamp())`;
    await tx`
      insert into public.membership_sales
        (id, tenant_id, kind, plan_version_id, plan_id, legal_entity_id, governing_law, terms_version,
          price_currency, price_minor, list_price_minor, plan_tier, plan_members_included,
          rate_id, rate_book_id, rate, rate_base, rate_quote, rate_effective_on, amount_mkd_minor,
          channel, sold_by, operation_key, request_hash, buyer_kind, member_user_id, branch_id)
      select ${id}, tenant_id, kind, plan_version_id, plan_id, legal_entity_id, governing_law,
        terms_version, price_currency, price_minor, list_price_minor, plan_tier, plan_members_included,
        rate_id, rate_book_id, rate, rate_base, rate_quote, rate_effective_on, amount_mkd_minor,
        channel, sold_by, ${operation}, request_hash, buyer_kind, member_user_id, branch_id
      from public.membership_sales where id = ${originalSaleId}
    `;
  });
  return id;
}

export function issueCash(
  db: Connection,
  f: Fixture,
  {
    entity,
    amount,
    actor = f.cash.issuer,
    saleId = f.cash.id,
    number = '0001',
    fiscal = '0001',
  }: {
    entity?: string;
    amount?: string;
    actor?: string;
    saleId?: string;
    number?: string;
    fiscal?: string;
  } = {}
) {
  return db<{ id: string; legal_entity_id: string }[]>`
    insert into public.membership_payments
      (id, tenant_id, legal_entity_id, sale_id, channel, amount_mkd_minor, issuer_id,
       document_type, document_version, document_series, document_number, office_id, fiscal_series, fiscal_number)
    select ${randomUUID()}, tenant_id, coalesce(${entity ?? null}, legal_entity_id), id, 'cash',
      coalesce(${amount ?? null}::bigint, amount_mkd_minor), ${actor},
      'internal_receipt', 1, 'OFFICE', ${number}, ${f.office}, 'REG-01', ${fiscal}
    from public.membership_sales where id = ${saleId}
    returning id, legal_entity_id
  `;
}

export function issueInvoice(
  f: Fixture,
  { saleId = f.bank.id, number = '0001', reference = 'BANK-01', db = f.admin as Connection } = {}
) {
  return db<{ id: string }[]>`
    insert into public.membership_payments
      (id, tenant_id, legal_entity_id, sale_id, channel, amount_mkd_minor, issuer_id,
       document_type, document_version, document_series, document_number, transfer_reference, receiving_account_ref)
    select ${randomUUID()}, tenant_id, legal_entity_id, id, 'bank_transfer', amount_mkd_minor,
      ${f.bank.issuer}, 'invoice', 1, 'TRANSFER', ${number}, ${reference}, ${f.account}
    from public.membership_sales where id = ${saleId}
    returning id
  `;
}

export function settleCash(
  f: Fixture,
  paymentId: string,
  verifier = f.cash.checker,
  db: Connection = f.admin
) {
  return db`
    insert into public.membership_payment_settlements
      (tenant_id, legal_entity_id, payment_id, channel, amount_mkd_minor, issuer_id, verifier_id,
       cash_hand_in_payment_id)
    select tenant_id, legal_entity_id, id, channel, amount_mkd_minor, issuer_id, ${verifier}, id
    from public.membership_payments where id = ${paymentId}
  `;
}

export function settleBank(
  f: Fixture,
  paymentId: string,
  reference: string,
  db: Connection = f.admin,
  { statement = 'ITEM-01', verifier = f.bank.checker } = {}
) {
  return db`
    insert into public.membership_payment_settlements
      (tenant_id, legal_entity_id, payment_id, channel, amount_mkd_minor, issuer_id, verifier_id,
       statement_account_ref, statement_item_ref, transfer_reference)
    select tenant_id, legal_entity_id, id, channel, amount_mkd_minor, issuer_id, ${verifier},
      ${f.account}, ${statement}, ${reference}
    from public.membership_payments where id = ${paymentId}
  `;
}

export async function recordHandIn(
  f: Fixture,
  paymentId: string,
  receiver = f.cash.checker,
  db: Connection = f.admin
) {
  const result = await db`
    insert into public.membership_cash_hand_ins
      (tenant_id, legal_entity_id, payment_id, office_id, collector_id, receiver_id)
    select tenant_id, legal_entity_id, id, office_id, issuer_id, ${receiver}
    from public.membership_payments where id = ${paymentId}
  `;
  assert.equal(result.count, 1);
}

export function reconcile(f: Fixture, paymentId: string) {
  return f.admin`
    insert into public.membership_payment_reconciliations
      (tenant_id, legal_entity_id, payment_id, recorded_by, recorded_at, evidence_ref)
    select tenant_id, legal_entity_id, id, ${f.cash.checker}, now(), 'DEPOSIT-01'
    from public.membership_payments where id = ${paymentId}
  `;
}

export async function closeCash(db: Connection, f: Fixture, paymentId: string, endingDelta = 0) {
  const closes = await db`
    insert into public.membership_office_cash_closes
      (tenant_id, legal_entity_id, office_id, business_date, closed_by, closed_at,
       opening_amount_mkd_minor, collected_amount_mkd_minor, deposited_amount_mkd_minor,
       ending_amount_mkd_minor)
    select tenant_id, legal_entity_id, office_id, '2026-12-10'::date, ${f.cash.checker}, now(),
      amount_mkd_minor, 0, 0, amount_mkd_minor + ${endingDelta}::bigint
    from public.membership_payments where id = ${paymentId}
  `;
  assert.equal(closes.count, 1);
  const items = await db`
    insert into public.membership_office_cash_close_items
      (tenant_id, legal_entity_id, office_id, business_date, payment_id, collector_id, state)
    select tenant_id, legal_entity_id, office_id, '2026-12-10'::date, id, issuer_id, 'collected'
    from public.membership_payments where id = ${paymentId}
  `;
  assert.equal(items.count, 1);
}

export function recordStatementForInvoice(
  tx: postgres.TransactionSql,
  f: Fixture,
  paymentId: string,
  { transaction = 'ITEM-01', recorder = f.bank.issuer, reverses = null as string | null } = {}
) {
  return tx<{ id: string }[]>`
    insert into public.membership_bank_statement_items (
      tenant_id, legal_entity_id, account_ref, bank_transaction_id, booked_on,
      amount_mkd_minor, payer_name, transfer_reference, recorder_id, reverses_item_id
    )
    select tenant_id, legal_entity_id, receiving_account_ref, ${transaction},
      (clock_timestamp() at time zone 'Europe/Skopje')::date,
      amount_mkd_minor, 'Synthetic payer', transfer_reference, ${recorder}, ${reverses}
    from public.membership_payments where id = ${paymentId}
    returning id
  `;
}
