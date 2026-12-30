import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { insertRateLinkedSale } from './exchange-rates-sale.fixture';
import { assertNoReceipt } from './privacy-request-approval.proofs';
import { finishClearedCommand } from './privacy-request-challenge.proofs';
import { reviewDigestOf } from './privacy-request-digest.proofs';
import {
  digest,
  openAndReview,
  other,
  withPrivacyBench,
  type Bench,
} from './privacy-request.fixture';
import { branch, neighbour, staff, subject, tenant } from './privacy-rights-persons.fixture';
import { sharedPrefix } from './privacy-rights-shared.fixture';

const lead = 'privacy-sale-candidate';
const book = 'privacy-sale-rate-book';

async function addPayment({ admin }: Bench, sale: string, number: string) {
  await admin.begin(async tx => {
    await tx`select set_config('app.current_tenant_id', ${tenant}, true),
      set_config('app.current_access_tenant_id', ${tenant}, true)`;
    const result = await tx`insert into public.membership_payments
      (id, tenant_id, legal_entity_id, sale_id, channel, amount_mkd_minor, issuer_id,
       document_type, document_version, document_series, document_number, office_id, fiscal_series, fiscal_number)
      select ${'privacy-sale-payment-' + number}, tenant_id, legal_entity_id, id, 'cash',
        amount_mkd_minor, ${staff}, 'internal_receipt', 1, 'OFFICE', ${number}, ${branch}, 'REG-01', ${number}
      from public.membership_sales where id = ${sale}`;
    assert.equal(result.count, 1);
  });
}

async function cloneLead({ admin }: Bench, id: string) {
  await admin`insert into public.member_leads
    (id, tenant_id, branch_id, agent_id, first_name, last_name, email, phone, status,
     consent_notice_version, consent_captured_at, capture_channel, updated_at)
    select ${id}, tenant_id, branch_id, agent_id, first_name, last_name,
      upper(${subject.email}), phone, 'paid', consent_notice_version, consent_captured_at, capture_channel, updated_at
    from public.member_leads where id = ${subject.user + '-lead'}`;
}

async function seedSales(bench: Bench) {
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
  const fixture = { admin, tenantId: tenant, actor: { id: staff } };
  const own = await insertRateLinkedSale(fixture, book, day, 'cash', branch, {
    kind: 'lead',
    id: lead,
  });
  const competing = await insertRateLinkedSale(fixture, book, day, 'cash', branch, {
    kind: 'lead',
    id: sharedPrefix + 'lead',
  });
  const [{ owner_branch }] = await admin<{ owner_branch: string | null }[]>`
    select branch_id as owner_branch from public."user" where id = ${neighbour.user}`;
  const owned = await insertRateLinkedSale(fixture, book, day, 'cash', owner_branch, {
    kind: 'member',
    id: neighbour.user,
  });
  await addPayment(bench, own.id, '0001');
  await addPayment(bench, competing.id, '0002');
  await addPayment(bench, owned.id, '0003');
  return day;
}

function confirmLead(id: string, reviewDigest: string) {
  const key = JSON.stringify(['member_leads', [id]]).replace(',', ', ');
  const hash = digest(`["wp13c-row-v2", ${JSON.stringify(key)}, "${reviewDigest}"]`);
  return JSON.stringify(['row', key, hash]);
}

async function saleRequest(bench: Bench, confirm: boolean) {
  const { number, lines } = await openAndReview(bench);
  const reviewDigest = reviewDigestOf(lines);
  const confirmations = confirm ? [confirmLead(lead, reviewDigest)] : [];
  const request = {
    number,
    email: subject.email,
    user: subject.user,
    tenant,
    reviewDigest,
    confirmations,
  };
  return { request, lines };
}

async function copySale(bench: Bench, confirm: boolean) {
  const { request, lines } = await saleRequest(bench, confirm);
  const relations = ['membership_payments', 'membership_sales'];
  assert.deepEqual(
    lines.filter(row => row.item === 'confirm' && relations.includes(row.name)),
    relations.map(name => ({ item: 'confirm', name, n: 1, facts: { key: [lead] } }))
  );
  assert.deepEqual(await finishClearedCommand(bench, 'approve', request), { ok: true, rows: [] });
  const result = await finishClearedCommand(bench, 'export', request);
  assert.ok(result.ok, result.ok ? undefined : result.message);
  assert.equal(result.rows.find(row => row.n === 8)?.records.length, confirm ? 1 : 0);
  const payments = result.rows.find(row => row.n === 9)?.records;
  assert.ok(payments);
  assert.deepEqual(
    payments.map(row => (row as { document_number: string }).document_number),
    confirm ? ['0001'] : []
  );
  const notices = result.rows.find(row => row.n === 55)?.records;
  assert.ok(notices);
  for (const relation of relations) {
    assert.equal(
      notices.some(
        notice =>
          notice !== null &&
          typeof notice === 'object' &&
          'kind' in notice &&
          notice.kind === 'unconfirmed_rows' &&
          'relation' in notice &&
          notice.relation === relation &&
          'count' in notice &&
          notice.count === 1
      ),
      !confirm
    );
  }
}

async function refusesNewPayment(bench: Bench, day: string, step: 'approve' | 'export') {
  const lateLead = `privacy-sale-late-${step}`;
  await cloneLead(bench, lateLead);
  const { id: sale } = await insertRateLinkedSale(
    { admin: bench.admin, tenantId: tenant, actor: { id: staff } },
    book,
    day,
    'cash',
    branch,
    { kind: 'lead', id: lateLead }
  );
  const { request } = await saleRequest(bench, true);
  if (step === 'export') {
    assert.deepEqual(await finishClearedCommand(bench, 'approve', request), { ok: true, rows: [] });
  }
  await addPayment(bench, sale, step === 'approve' ? '0004' : '0005');
  assert.deepEqual(await finishClearedCommand(bench, step, request), {
    ok: false,
    code: 'P1318',
    message: 'RESULT_CHANGED',
  });
  await assertNoReceipt(bench.admin, request.number);
}

async function refusesForeignLead(bench: Bench) {
  const email = 'namesake@example.invalid';
  const { lines, number } = await openAndReview(bench, { ...other, email });
  const reviewDigest = reviewDigestOf(lines);
  const request = {
    ...other,
    number,
    email,
    reviewDigest,
    confirmations: [confirmLead(lead, reviewDigest)],
  };
  assert.deepEqual(await finishClearedCommand(bench, 'approve', request), {
    ok: false,
    code: 'P1318',
    message: 'RESULT_CHANGED',
  });
  const baseline = await finishClearedCommand(bench, 'approve', { ...request, confirmations: [] });
  assert.deepEqual(baseline, { ok: true, rows: [] });
  const copy = await finishClearedCommand(bench, 'export', request);
  assert.ok(copy.ok, copy.ok ? undefined : copy.message);
  assert.deepEqual(
    copy.rows.filter(({ n }) => n === 8 || n === 9).map(({ records }) => records),
    [[], []]
  );
}

export async function provesConfirmedSale(t: TestContext) {
  await withPrivacyBench(t, 'privacy_confirmed_sale', async bench => {
    const day = await seedSales(bench);
    await t.test('an unconfirmed lead counts a withheld sale and payment', () =>
      copySale(bench, false)
    );
    await t.test('a confirmed lead brings only its sale and payment', () => copySale(bench, true));
    await t.test('another tenant cannot confirm the lead or copy its sale', () =>
      refusesForeignLead(bench)
    );
    await t.test('a new payment invalidates the review', () =>
      refusesNewPayment(bench, day, 'approve')
    );
    await t.test('a new payment invalidates the approval', () =>
      refusesNewPayment(bench, day, 'export')
    );
  });
}
