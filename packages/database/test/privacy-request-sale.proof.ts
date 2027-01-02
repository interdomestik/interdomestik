import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { runSequentially } from './in-order';
import { assertNoReceipt } from './privacy-request-approval.proofs';
import { finishClearedCommand } from './privacy-request-challenge.proofs';
import { reviewDigestOf, rowConfirmation } from './privacy-request-digest.proofs';
import { provesConvertedContact } from './privacy-request-review-race.proofs';
import {
  addPayment,
  lead,
  seedLateSale,
  seedSales,
  type SaleLaw,
} from './privacy-request-sale.fixture';
import { openAndReview, other, withPrivacyBench, type Bench } from './privacy-request.fixture';
import { subject, tenant } from './privacy-rights-persons.fixture';

async function saleRequest(bench: Bench, confirm: boolean) {
  const { number, lines } = await openAndReview(bench);
  const reviewDigest = reviewDigestOf(lines);
  const confirmations = confirm ? [rowConfirmation('member_leads', lead, reviewDigest)] : [];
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

type LinkedCash = Awaited<ReturnType<typeof seedSales>>['cash'];

async function copySale(bench: Bench, confirm: boolean, cash: LinkedCash) {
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
  const attempts = result.rows.find(row => row.n === 51)?.records;
  assert.ok(attempts);
  assert.deepEqual(
    attempts.filter(row => (row as LinkedCash).amount === cash.amount),
    confirm ? [cash] : []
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
  const sale = await seedLateSale(bench, day, lateLead);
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
    confirmations: [rowConfirmation('member_leads', lead, reviewDigest)],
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

async function provesSaleOfMarket(t: TestContext, law: SaleLaw, currency: string) {
  await withPrivacyBench(t, `privacy_confirmed_sale_${law.toLowerCase()}`, async bench => {
    const { day, cash } = await seedSales(bench, law);
    assert.equal(cash.currency, currency);
    await t.test('an unconfirmed lead counts a withheld sale and payment', () =>
      copySale(bench, false, cash)
    );
    await t.test('a confirmed lead brings only its sale and payment', () =>
      copySale(bench, true, cash)
    );
    await t.test('another tenant cannot confirm the lead or copy its sale', () =>
      refusesForeignLead(bench)
    );
    await t.test('a new payment invalidates the review', () =>
      refusesNewPayment(bench, day, 'approve')
    );
    await t.test('a new payment invalidates the approval', () =>
      refusesNewPayment(bench, day, 'export')
    );
    await t.test('review refuses or reports the converted sale and payment truthfully', () =>
      provesConvertedContact(bench, lead, 'membership_payments')
    );
  });
}

export async function provesConfirmedSale(t: TestContext) {
  await runSequentially(
    [
      ['MK', 'MKD'],
      ['XK', 'EUR'],
    ] as const,
    ([law, currency]) => t.test(`law ${law}`, child => provesSaleOfMarket(child, law, currency))
  );
}
