import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { runSequentially } from './in-order';
import { assertNoReceipt, type CopyPart } from './privacy-request-approval.proofs';
import { privacyCall } from './privacy-request-call.fixture';
import {
  finishClearedCommand,
  withCommand,
  record,
  type ChallengeRequest,
} from './privacy-request-challenge.proofs';
import { addWithheldCopyRows, run, withheldCasePath } from './privacy-request-rows.fixture';
import {
  add,
  countOf,
  digest,
  openAndReview,
  review,
  withPrivacyBench,
  type Bench,
  type Line,
} from './privacy-request.fixture';
import { neighbour, subject, tenant } from './privacy-rights.fixture';

export function reviewDigestOf(lines: readonly Line[]) {
  const value = lines.find(line => line.item === 'open_point')?.facts?.reviewDigest;
  assert.equal(typeof value, 'string');
  assert.match(String(value), /^[0-9a-f]{64}$/u);
  return String(value);
}

async function reviewedRequest(bench: Bench) {
  const { number, lines } = await openAndReview(bench, { cases: [subject.case] });
  return {
    lines,
    request: {
      number,
      email: subject.email,
      user: subject.user,
      tenant,
      reviewDigest: reviewDigestOf(lines),
    },
  };
}

const changedResult = { ok: false, code: 'P1318', message: 'RESULT_CHANGED' };
const noticeKey = `${subject.user}-notice`;
const downloadKey = `${subject.user}-download`;

const pgArray = (...values: string[]) =>
  `[${values.map(value => JSON.stringify(value)).join(', ')}]`;
export function rowConfirmation(relation: string, row: string, reviewed: string, digestKey = row) {
  const itemKey = `[${JSON.stringify(relation)}, ${pgArray(row)}]`;
  const keyForDigest = `[${JSON.stringify(relation)}, ${pgArray(digestKey)}]`;
  return pgArray('row', itemKey, digest(pgArray('wp13c-row-v2', keyForDigest, reviewed)));
}

const changes: ReadonlyArray<readonly [string, (bench: Bench) => Promise<unknown>]> = [
  [
    'same-key value change',
    ({ admin }) =>
      admin`update notifications set content = 'changed copy content' where id = ${noticeKey}`,
  ],
  [
    'equal-count key replacement',
    ({ admin }) =>
      admin.begin(async tx => {
        await tx`delete from notification_preview_restrictions where notification_id = ${noticeKey}`;
        await tx`update notifications set id = ${noticeKey + '-new'} where id = ${noticeKey}`;
      }),
  ],
  [
    'changed unconfirmed evidence',
    ({ admin }) =>
      admin`update lead_downloads set resource_code = 'changed-guide' where id = ${downloadKey}`,
  ],
  [
    'changed holder',
    ({ admin }) =>
      add(
        admin,
        run('new-holder', {
          entity_type: 'policy',
          entity_id: `${neighbour.user}-policy`,
          request_json: { fileUrl: withheldCasePath },
        })
      ),
  ],
];

async function rejectsChangedReview(bench: Bench, change: (bench: Bench) => Promise<unknown>) {
  await addWithheldCopyRows(bench);
  const { request, lines } = await reviewedRequest(bench);
  assert.equal(countOf(lines, 'unproven', 'lead_downloads'), 1);
  await change(bench);
  assert.deepEqual(await finishClearedCommand(bench, 'approve', request), changedResult);
  await assertNoReceipt(bench.admin, request.number);
}

async function rejectsReplay(bench: Bench) {
  const { request } = await reviewedRequest(bench);
  const nextDigest = reviewDigestOf(await review(bench.operator, request.number));
  assert.notEqual(nextDigest, request.reviewDigest);
  const original = rowConfirmation('lead_downloads', downloadKey, request.reviewDigest);
  const wrongKey = rowConfirmation('lead_downloads', downloadKey, nextDigest, 'different-download');

  await withCommand(bench, 'approve', request, async ({ challenge, finished }) => {
    assert.equal(
      await record(bench.approver, request.number, 'approve', await challenge, 0, 2),
      'ROLE_CHECK_CLEAR'
    );
    assert.deepEqual(await finished, changedResult);
  });
  await runSequentially([original, wrongKey], async confirmation => {
    const next = { ...request, reviewDigest: nextDigest, confirmations: [confirmation] };
    await withCommand(bench, 'approve', next, async ({ challenge, finished }) => {
      assert.equal(
        await record(bench.approver, request.number, 'approve', await challenge, 0, 2),
        'ROLE_CHECK_CLEAR'
      );
      assert.deepEqual(await finished, changedResult);
    });
  });
  await assertNoReceipt(bench.admin, request.number);
}

export async function assertReceipt({ admin }: Bench, number: string, rows: CopyPart[]) {
  const [receipt] = await admin`select r.state, a.action, a.metadata ->> 'request' as request,
    a.metadata -> 'counts' as counts from privacy_requests r join audit_log a on a.id = r.export_audit_id
    and a.tenant_id = r.tenant_id and a.entity_id = r.user_id where r.id = ${number}`;
  assert.deepEqual(receipt, {
    state: 'exported',
    action: 'privacy.export_executed',
    request: number,
    counts: Object.fromEntries(rows.map(({ part, records }) => [part, records.length])),
  });
  assert.equal(rows.length, 55);
}

async function approvesWithClearanceAndConfirmation(bench: Bench, request: ChallengeRequest) {
  const result = await finishClearedCommand(bench, 'approve', request);
  assert.deepEqual(result, { ok: true, rows: [] });
  const [approved] = await bench.admin`select approved_digest, roles_checked_run,
    roles_checked_by from privacy_requests where id = ${request.number}`;
  assert.match(approved.approved_digest, /^[0-9a-f]{64}$/u);
  assert.notEqual(approved.approved_digest, request.reviewDigest);
  assert.equal(approved.roles_checked_run, null);
  assert.ok(approved.roles_checked_by);
}

async function confirmsOneReviewedRow(bench: Bench) {
  const { request } = await reviewedRequest(bench);
  assert.equal(
    await privacyCall<{ status: string }>(bench.approver, 'record', {
      request: request.number,
      generation: '1',
      found: '0',
    }).then(([row]) => row.status),
    'ROLE_CHECK_CLEAR'
  );
  // Both recorders changed clearance bookkeeping since the review. Approval still accepts its digest.
  await approvesWithClearanceAndConfirmation(bench, {
    ...request,
    confirmations: [rowConfirmation('lead_downloads', downloadKey, request.reviewDigest)],
  });
  const exported = await finishClearedCommand(bench, 'export', request);
  assert.ok(exported.ok, exported.ok ? undefined : exported.message);
  assert.ok(
    exported.rows
      .find(({ n }) => n === 17)
      ?.records.some(
        row =>
          typeof row === 'object' &&
          row !== null &&
          'resource_code' in row &&
          row.resource_code === 'guide'
      )
  );
  await assertReceipt(bench, request.number, exported.rows);
}

async function rejectsChangedApproval(bench: Bench) {
  const { request } = await reviewedRequest(bench);
  await approvesWithClearanceAndConfirmation(bench, request);
  await bench.admin`update notifications set content = 'changed after approval' where id = ${noticeKey}`;
  assert.deepEqual(await finishClearedCommand(bench, 'export', request), changedResult);
  await assertNoReceipt(bench.admin, request.number);
}

export async function provePrivacyDigests(t: TestContext) {
  const proofs = [
    ...changes.map(
      ([name, change]) => [name, (bench: Bench) => rejectsChangedReview(bench, change)] as const
    ),
    ['replayed generation and row bindings', rejectsReplay],
    ['clearance bookkeeping and one confirmed row with receipt counts', confirmsOneReviewedRow],
    ['projection change after approval', rejectsChangedApproval],
  ] as const;
  await runSequentially(proofs, ([name, proof]) =>
    t.test(name, sub => withPrivacyBench(sub, 'privacy_digest', proof))
  );
}
