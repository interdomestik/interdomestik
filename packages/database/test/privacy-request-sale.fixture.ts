import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { firstRate, insertRate } from './exchange-rates.fixture';
import type { Bench } from './privacy-request.fixture';
import { branch, neighbour, staff, subject, tenant } from './privacy-rights-persons.fixture';
import { sharedPrefix } from './privacy-rights-shared.fixture';

export const lead = 'privacy-sale-candidate';
const book = 'privacy-sale-rate-book';
const termsVersion = 'test-v1';
const priceMinor = 1000;

/** The law of the selling entity decides the currency of a lead's cash. */
export type SaleLaw = 'MK' | 'XK';
type Buyer = { kind: 'lead' | 'member'; id: string };

async function seedPlan(tx: postgres.TransactionSql, law: SaleLaw) {
  const entityId = randomUUID();
  const planId = randomUUID();
  const planVersionId = randomUUID();
  await tx`insert into public.legal_entities
    (id, tenant_id, legal_name, country_code, governing_law, terms_version)
    values (${entityId}, ${tenant}, 'Test sale entity', ${law}, ${law}, ${termsVersion})`;
  await tx`insert into public.membership_plans
    (id, tenant_id, name, tier, interval, currency, price, members_included, is_active, updated_at)
    values (${planId}, ${tenant}, 'Test sale plan', 'basic', 'year', 'EUR',
      ${priceMinor}::numeric / 100, 1, true, now())`;
  await tx`insert into public.membership_plan_versions
    (id, tenant_id, plan_id, version, legal_entity_id, tier, interval, members_included,
      list_price_minor, price_currency, published_by)
    values (${planVersionId}, ${tenant}, ${planId}, 1, ${entityId}, 'basic', 'year', 1,
      ${priceMinor}, 'EUR', ${staff})`;
  return { entityId, planId, planVersionId };
}

function insertSale(
  { admin }: Bench,
  day: string,
  branchId: string | null,
  buyer: Buyer,
  law: SaleLaw = 'MK'
) {
  const operationKey = randomUUID();
  const saleId = randomUUID();
  return admin.begin('isolation level read committed', async tx => {
    const { entityId, planId, planVersionId } = await seedPlan(tx, law);
    const leadId = buyer.kind === 'lead' ? buyer.id : null;
    const memberId = buyer.kind === 'member' ? buyer.id : null;
    const [attribution] = leadId
      ? await tx<{ agent_id: string | null }[]>`
        select agent_id from public.member_leads where tenant_id = ${tenant} and id = ${leadId}`
      : [];
    const [existing] = await tx`select id from exchange_rates
      where tenant_id = ${tenant} and book_id = ${book} and effective_on = ${day}::date`;
    if (!existing) await insertRate(tx, firstRate(tenant, book, day));
    const [rate] = await tx<{ id: string; amount_mkd_minor: string }[]>`
      select id, (round(${priceMinor}::numeric * rate * 0.01) * 100)::bigint::text as amount_mkd_minor
      from public.exchange_rates
      where tenant_id = ${tenant} and book_id = ${book} and effective_on = ${day}::date
      order by effective_on desc, revision desc limit 1`;
    assert.ok(rate, 'the book must have an effective rate before recording a sale');

    await tx`select set_config('app.current_tenant_id', ${tenant}, true),
      set_config('app.current_access_tenant_id', ${tenant}, true)`;
    const checkId = randomUUID();
    await tx`insert into public.exchange_rate_check_events
      (id, tenant_id, book_id, legal_entity_id, actor_id, kind, operation_key)
      values (${checkId}, ${tenant}, ${book}, ${entityId}, ${staff}, 'start', ${randomUUID()})`;
    await tx`insert into public.exchange_rate_verifications
      (id, tenant_id, legal_entity_id, book_id, rate_id, base, quote, rate_effective_on,
        observed_rate, source_ref, verified_by, operation_key, check_id)
      select ${randomUUID()}, tenant_id, ${entityId}, book_id, id, base, quote, effective_on,
        rate, 'nbrm:truncate-proof', ${staff}, ${randomUUID()}, ${checkId}
      from public.exchange_rates where tenant_id = ${tenant} and id = ${rate.id}`;

    const [{ request_hash }] = await tx<{ request_hash: string }[]>`
      insert into public.membership_sale_claims (tenant_id, operation_key, request_hash, claimed_at)
      values (${tenant}, ${operationKey}, public.membership_individual_sale_hash(
        ${buyer.kind}, ${buyer.id}, ${planVersionId}, ${termsVersion}, ${rate.id},
        ${rate.amount_mkd_minor}::bigint, 'cash'), clock_timestamp())
      returning request_hash`;
    const [sale] = await tx<{ id: string }[]>`
      insert into public.membership_sales
        (id, tenant_id, kind, plan_version_id, plan_id, legal_entity_id, governing_law, terms_version,
          price_currency, price_minor, list_price_minor, plan_tier, plan_members_included,
          rate_id, rate_book_id, rate, rate_base, rate_quote, rate_effective_on, amount_mkd_minor,
          channel, sold_by, operation_key, request_hash, buyer_kind, lead_id, member_user_id, agent_id, branch_id)
      select ${saleId}, r.tenant_id, 'individual', ${planVersionId}, ${planId}, ${entityId}, ${law},
        ${termsVersion}, 'EUR', ${priceMinor}::bigint, ${priceMinor}::bigint, 'basic', 1,
        r.id, r.book_id, r.rate, r.base, r.quote, r.effective_on, ${rate.amount_mkd_minor}::bigint,
        'cash', ${staff}, ${operationKey}, ${request_hash}, ${buyer.kind},
        ${leadId}, ${memberId}, ${attribution?.agent_id ?? null}, ${branchId}
      from public.exchange_rates r where r.tenant_id = ${tenant} and r.id = ${rate.id}
      returning id`;
    assert.ok(sale, 'the fixture must insert a rate-linked sale');
    return sale.id;
  });
}

export async function addPayment({ admin }: Bench, sale: string, number: string) {
  await admin.begin(async tx => {
    await tx`select set_config('app.current_tenant_id', ${tenant}, true),
      set_config('app.current_access_tenant_id', ${tenant}, true)`;
    const result = await tx`insert into public.membership_payments
      (id, tenant_id, legal_entity_id, sale_id, channel, amount_mkd_minor, issuer_id,
       document_type, document_version, document_series, document_number, office_id, fiscal_series, fiscal_number)
      select gen_random_uuid(), tenant_id, legal_entity_id, id, 'cash',
        amount_mkd_minor, ${staff}, 'internal_receipt', 1, 'OFFICE', ${number}, ${branch}, 'REG-01', ${number}
      from public.membership_sales where id = ${sale}`;
    assert.equal(result.count, 1);
  });
}

/** The verified cash of the sale's lead, linked to the sale, in the currency of its market. */
async function addLinkedCash({ admin }: Bench, sale: string, law: SaleLaw) {
  return admin.begin(async tx => {
    await tx`select set_config('app.current_tenant_id', ${tenant}, true),
      set_config('app.current_access_tenant_id', ${tenant}, true)`;
    const [cash] = await tx<{ amount: number; currency: string }[]>`
      insert into public.lead_payment_attempts
        (id, tenant_id, lead_id, sale_id, method, status, amount, currency, updated_at)
      select 'privacy-sale-linked-cash', tenant_id, lead_id, id, 'cash', 'succeeded',
        (case when ${law} = 'XK' then list_price_minor else amount_mkd_minor end)::int,
        case when ${law} = 'XK' then 'EUR' else 'MKD' end, now()
      from public.membership_sales where id = ${sale}
      returning amount, currency`;
    return { ...cash, method: 'cash', status: 'succeeded' };
  });
}

/** One address per tenant and spelling: every synthetic lead of the subject writes it its own way. */
function spelling(id: string) {
  const [name = '', domain = ''] = subject.email.split('@');
  if (id === lead) return subject.email.toUpperCase();
  return id.endsWith('approve')
    ? `${name.toUpperCase()}@${domain}`
    : `${name}@${domain.toUpperCase()}`;
}

async function cloneLead({ admin }: Bench, id: string) {
  await admin`insert into public.member_leads
    (id, tenant_id, branch_id, agent_id, first_name, last_name, email, phone, status,
     consent_notice_version, consent_captured_at, capture_channel, updated_at)
    select ${id}, tenant_id, branch_id, agent_id, first_name, last_name,
      ${spelling(id)}, phone, 'paid', consent_notice_version, consent_captured_at, capture_channel, updated_at
    from public.member_leads where id = ${subject.user + '-lead'}`;
}

export async function seedLateSale(bench: Bench, day: string, id: string) {
  await cloneLead(bench, id);
  return insertSale(bench, day, branch, { kind: 'lead', id });
}

export async function seedSales(bench: Bench, law: SaleLaw) {
  const { admin } = bench;
  await cloneLead(bench, lead);
  const day = await admin.begin(async tx => {
    await tx`select set_config('app.current_tenant_id', ${tenant}, true),
      set_config('app.current_access_tenant_id', ${tenant}, true)`;
    await tx`insert into public.exchange_rate_books (id, tenant_id, base, quote)
      values (${book}, ${tenant}, 'EUR', 'MKD')`;
    await tx`insert into public.exchange_rate_verification_limits (tenant_id, max_age_seconds)
      values (${tenant}, 3600)`;
    const [{ effective_on }] = await tx<
      { effective_on: string }[]
    >`insert into public.exchange_rate_check_windows
      (id, tenant_id, book_id, effective_on, opens_at, deadline_at, approval_ref)
      select 'privacy-sale-rate-window', ${tenant}, ${book}, day,
        day::timestamp at time zone 'Europe/Skopje',
        (day + 1)::timestamp at time zone 'Europe/Skopje', 'privacy-fixture'
      from (select (clock_timestamp() at time zone 'Europe/Skopje')::date as day) calendar
      returning effective_on::text`;
    return effective_on;
  });
  const own = await insertSale(bench, day, branch, { kind: 'lead', id: lead }, law);
  const competing = await insertSale(bench, day, branch, {
    kind: 'lead',
    id: sharedPrefix + 'lead',
  });
  const [{ owner_branch }] = await admin<{ owner_branch: string | null }[]>`
    select branch_id as owner_branch from public."user" where id = ${neighbour.user}`;
  const owned = await insertSale(bench, day, owner_branch, { kind: 'member', id: neighbour.user });
  await addPayment(bench, own, '0001');
  await addPayment(bench, competing, '0002');
  await addPayment(bench, owned, '0003');
  return { day, cash: await addLinkedCash(bench, own, law) };
}
