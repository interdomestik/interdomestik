import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { runSequentially } from './in-order';
import { assertNoReceipt } from './privacy-request-approval.proofs';
import { finishClearedCommand } from './privacy-request-challenge.proofs';
import { assertReceipt, reviewDigestOf } from './privacy-request-digest.proofs';
import {
  addWithheldCopyRows,
  attachment,
  assertWithheldCopy,
  withheldConfirmationCases,
} from './privacy-request-rows.fixture';
import {
  add,
  countOf,
  digest,
  openAndReview,
  other,
  withPrivacyBench,
  type Bench,
} from './privacy-request.fixture';
import { sharedPrefix } from './privacy-rights-shared.fixture';
import { neighbour, subject, tenant } from './privacy-rights.fixture';

export async function refusesUnavailableConfirmations(t: TestContext) {
  await withPrivacyBench(t, 'privacy_withheld_confirmations', async bench => {
    await addWithheldCopyRows(bench);
    await runSequentially(withheldConfirmationCases, ([name, confirmations]) =>
      t.test(name, async () => {
        const { number, lines } = await openAndReview(bench, { cases: [subject.case] });
        const request = {
          number,
          email: subject.email,
          user: subject.user,
          tenant,
          reviewDigest: reviewDigestOf(lines),
          confirmations,
        };
        assert.deepEqual(await finishClearedCommand(bench, 'approve', request), {
          ok: false,
          code: 'P1314',
          message: 'MAP_INCOMPLETE',
        });
        await assertNoReceipt(bench.admin, number);
      })
    );
  });
}

export async function provesWithheldCopy(t: TestContext) {
  await withPrivacyBench(t, 'privacy_withheld_copy', async bench => {
    await addWithheldCopyRows(bench);
    await add(
      bench.admin,
      [
        'webhook_events',
        {
          id: 'privacy-invoice-event',
          tenant_id: tenant,
          provider: 'paddle',
          processing_scope_key: `tenant:${tenant}`,
          provider_transaction_id: 'privacy-copy-invoice',
          dedupe_key: 'privacy-invoice-event',
          payload_hash: 'synthetic',
        },
      ],
      [
        'billing_invoices',
        {
          id: 'privacy-copy-invoice',
          tenant_id: tenant,
          billing_entity: 'mk',
          provider: 'paddle',
          provider_transaction_id: 'privacy-copy-invoice',
          webhook_event_id: 'privacy-invoice-event',
          subscription_id: `${subject.user}-sub`,
          amount_total: '12.00',
          currency_code: 'MKD',
        },
      ]
    );
    const { number, lines } = await openAndReview(bench, { cases: [subject.case] });
    const reviewDigest = reviewDigestOf(lines);
    const request = { number, email: subject.email, user: subject.user, tenant, reviewDigest };
    const approval = await finishClearedCommand(bench, 'approve', request);
    assert.ok(approval.ok, approval.ok ? undefined : approval.message);
    const exported = await finishClearedCommand(bench, 'export', request);
    assert.ok(exported.ok, exported.ok ? undefined : exported.message);
    assertWithheldCopy(exported.rows, lines);
    assert.ok(
      exported.rows
        .find(({ n }) => n === 10)
        ?.records.some(
          row =>
            typeof row === 'object' &&
            row !== null &&
            'provider' in row &&
            row.provider === 'paddle'
        )
    );
    await assertReceipt(bench, number, exported.rows);
  });
}

const pendingLead = 'privacy-payment-unconverted-lead';
const verification = 'Synthetic verification for the confirmed lead';

async function seedLeadPayments({ admin }: Bench) {
  await admin`insert into member_leads
    (id, tenant_id, branch_id, agent_id, first_name, last_name, email, phone, status,
      consent_notice_version, consent_captured_at, capture_channel, updated_at)
    select ${pendingLead}, tenant_id, branch_id, agent_id, first_name, last_name,
      upper(${subject.email}), phone, 'paid', consent_notice_version, consent_captured_at, capture_channel, updated_at
    from member_leads where id = ${subject.user + '-lead'}`;
  await admin`insert into lead_payment_attempts
    (id, tenant_id, lead_id, method, status, amount, verification_note, updated_at)
    values ('privacy-payment-eligible', ${tenant}, ${pendingLead},
              'cash', 'succeeded', 101, ${verification}, now()),
           ('privacy-payment-other-tenant', ${other.tenant}, ${pendingLead},
              'cash', 'succeeded', 102, 'Other tenant verification', now()),
           ('privacy-payment-competing-link', ${tenant}, ${sharedPrefix + 'lead'},
              'cash', 'succeeded', 103, 'Other account verification', now())`;
  const doc = attachment(
    'privacy-attempt-document',
    'payment_attempt',
    'privacy-payment-eligible',
    'pii/synthetic/attempt-document.pdf'
  );
  doc[1].mime_type = 'application/x-synthetic-privacy';
  await add(admin, doc);
}

async function copyLeadPayments(bench: Bench, confirm: boolean) {
  const { number, lines } = await openAndReview(bench);
  assert.equal(countOf(lines, 'other_account', 'member_leads'), 1);
  const reviewDigest = reviewDigestOf(lines);
  const key = JSON.stringify(['member_leads', [pendingLead]]).replace(',', ', ');
  const hash = digest(`["wp13c-row-v2", ${JSON.stringify(key)}, "${reviewDigest}"]`);
  const confirmations = confirm ? [JSON.stringify(['row', key, hash])] : [];
  const request = {
    number,
    email: subject.email,
    user: subject.user,
    tenant,
    reviewDigest,
    confirmations,
  };
  assert.deepEqual(await finishClearedCommand(bench, 'approve', request), { ok: true, rows: [] });
  const result = await finishClearedCommand(bench, 'export', request);
  assert.ok(result.ok, result.ok ? undefined : result.message);
  const payments = result.rows.find(({ n }) => n === 51)?.records;
  assert.deepEqual(
    payments,
    (confirm ? [100, 101] : [100]).map(amount => ({
      amount,
      currency: 'EUR',
      method: 'cash',
      status: 'succeeded',
    }))
  );
  const notes = result.rows.find(({ n }) => n === 53)?.records;
  assert.ok(notes);
  assert.equal(notes.includes(verification), confirm);
  assert.ok(
    !notes.some(
      note =>
        typeof note === 'string' &&
        (/Other (tenant|account) verification/u.test(note) || note.includes(neighbour.name))
    )
  );
  const notices = result.rows.find(({ n }) => n === 55)?.records;
  assert.ok(notices);
  const knownFiles = new Set(lines.filter(row => row.item === 'file').map(row => row.name));
  assert.ok(
    notices.some(
      notice =>
        notice !== null &&
        typeof notice === 'object' &&
        'kind' in notice &&
        notice.kind === 'files_withheld' &&
        'count' in notice &&
        notice.count === knownFiles.size + 1
    )
  );
  const documentRows = JSON.stringify(result.rows.filter(({ n }) => n === 50 || n === 54));
  assert.ok(!documentRows.includes('attempt-document'));
  assert.ok(!documentRows.includes('application/x-synthetic-privacy'));
  assert.equal(
    notices.some(
      notice =>
        notice &&
        typeof notice === 'object' &&
        'kind' in notice &&
        notice.kind === 'unconfirmed_rows' &&
        'relation' in notice &&
        notice.relation === 'lead_payment_attempts' &&
        'count' in notice &&
        notice.count === 1
    ),
    !confirm
  );
}

export async function provesConfirmedLeadPayments(t: TestContext) {
  await withPrivacyBench(t, 'privacy_confirmed_payments', async bench => {
    await seedLeadPayments(bench);
    await t.test('review counts eligible payments separately', async () => {
      const { lines } = await openAndReview(bench);
      assert.deepEqual(
        lines.filter(({ item, name }) => item === 'confirm' && name === 'lead_payment_attempts'),
        [{ item: 'confirm', name: 'lead_payment_attempts', n: 1, facts: { key: [pendingLead] } }]
      );
    });
    await runSequentially([false, true], confirm =>
      t.test(
        confirm
          ? 'confirmed lead includes its eligible payment and note'
          : 'withheld lead omits payment and note',
        () => copyLeadPayments(bench, confirm)
      )
    );
  });
}
