import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { runSequentially } from './in-order';
import { assertNoReceipt } from './privacy-request-approval.proofs';
import { finishClearedCommand } from './privacy-request-challenge.proofs';
import { assertReceipt, reviewDigestOf, rowConfirmation } from './privacy-request-digest.proofs';
import {
  candidateDocument,
  candidatePath,
  pendingLead,
  seedLeadPayments,
  verification,
} from './privacy-request-payment.fixture';
import { provesConvertedContact } from './privacy-request-review-race.proofs';
import {
  addWithheldCopyRows,
  assertWithheldCopy,
  withheldConfirmationCases,
} from './privacy-request-rows.fixture';
import {
  add,
  countOf,
  digest,
  openAndReview,
  withPrivacyBench,
  type Bench,
} from './privacy-request.fixture';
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

async function copyLeadPayments(bench: Bench, confirm: boolean) {
  const { number, lines } = await openAndReview(bench);
  assert.equal(countOf(lines, 'other_account', 'member_leads'), 1);
  const reviewDigest = reviewDigestOf(lines);
  const confirmations = confirm ? [rowConfirmation('member_leads', pendingLead, reviewDigest)] : [];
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
  assert.ok(!knownFiles.has(digest(candidatePath)));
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

export async function checkChangedCandidateHolder(
  bench: Bench,
  step: 'approve' | 'export',
  shouldRefuse = true
) {
  const { number, lines } = await openAndReview(bench);
  assert.ok(!lines.some(({ item, name }) => item === 'file' && name === digest(candidatePath)));
  const request = {
    number,
    email: subject.email,
    user: subject.user,
    tenant,
    reviewDigest: reviewDigestOf(lines),
  };
  if (step === 'export') {
    assert.deepEqual(await finishClearedCommand(bench, 'approve', request), { ok: true, rows: [] });
  }
  const id = 'privacy-neighbour-holds-candidate-file';
  await add(bench.admin, [
    'policies',
    {
      id,
      tenant_id: tenant,
      user_id: neighbour.user,
      file_url: candidatePath,
      provider: 'Synthetic insurer',
      policy_number: id,
      analysis_json: {},
    },
  ]);
  try {
    const fresh = await openAndReview(bench);
    assert.ok(
      !fresh.lines.some(({ item, name }) => item === 'file' && name === digest(candidatePath))
    );
    const decision = await finishClearedCommand(bench, step, request);
    if (shouldRefuse) {
      assert.deepEqual(decision, { ok: false, code: 'P1318', message: 'RESULT_CHANGED' });
      await assertNoReceipt(bench.admin, number);
    } else {
      assert.deepEqual(decision, { ok: true, rows: [] });
    }
  } finally {
    await bench.admin`delete from policies where id = ${id}`;
  }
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
    await t.test('approval binds a new holder of a withheld candidate file', () =>
      checkChangedCandidateHolder(bench, 'approve')
    );
    await t.test('export binds a new holder of a withheld candidate file', () =>
      checkChangedCandidateHolder(bench, 'export')
    );
    await t.test('review refuses or reports the converted payment lead truthfully', () =>
      provesConvertedContact(bench, pendingLead, 'documents', candidateDocument)
    );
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
