import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { runSequentially } from './in-order';
import { assertNoReceipt } from './privacy-request-approval.proofs';
import { finishClearedCommand } from './privacy-request-challenge.proofs';
import { assertReceipt, reviewDigestOf } from './privacy-request-digest.proofs';
import {
  addWithheldCopyRows,
  assertWithheldCopy,
  withheldConfirmationCases,
} from './privacy-request-rows.fixture';
import { add, openAndReview, withPrivacyBench } from './privacy-request.fixture';
import { subject, tenant } from './privacy-rights.fixture';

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
