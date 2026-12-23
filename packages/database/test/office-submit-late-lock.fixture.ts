import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { ids } from './k1-role-writer.fixture';
import {
  assertRefused,
  auditHolder,
  deadlineIn,
  expiredScope,
  expiredSession,
  expireSessionAt,
  nearScopeDeadline,
  renewSession,
  submissionFor,
  whileBlocked,
  type Holder,
} from './office-late-lock.fixture';
import {
  evidenceRef,
  issueScope,
  office,
  officeCommand,
  type OfficeCast,
} from './office-registration.fixture';

type Logins = Readonly<{
  admin: postgres.Sql;
  observer: postgres.Sql;
  issuer: postgres.Sql;
  call: postgres.Sql;
  cast: OfficeCast;
}>;

/** Every effect of a submission, with the registration row itself. */
async function submissionEffects(admin: postgres.Sql, registration: string) {
  type Row = Record<string, unknown>;
  const [row] = await admin<
    { registration: Row; receipts: number; lists: number; rows: Row[]; audits: number }[]
  >`SELECT to_jsonb(g) AS registration,
      (SELECT count(*)::int FROM office_registration_receipts k WHERE k.registration_id = g.id) AS receipts,
      (SELECT count(*)::int FROM membership_import_lists l WHERE l.source_key = s.source_key) AS lists,
      (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]') FROM membership_import_rows r
        JOIN membership_import_lists l ON l.id = r.list_id WHERE l.source_key = s.source_key) AS rows,
      (SELECT count(*)::int FROM audit_log a WHERE a.entity_id = g.id::text
        AND a.action = 'office_registration.submit') AS audits
    FROM office_registrations g JOIN office_registration_scopes s ON s.id = g.scope_id
    WHERE g.id = ${registration}::uuid`;
  assert.ok(row);
  return { ...row };
}

type Effects = Awaited<ReturnType<typeof submissionEffects>>;

/** The stored state, not the command's answer, names the submitted list and its open row. */
function assertSubmitted({ registration, rows }: Effects, revision: number) {
  assert.deepEqual([registration.state, registration.revision], ['pending', revision]);
  const submitted = rows.filter(row => row.id === registration.row_id);
  assert.deepEqual(
    submitted.map(row => [row.list_id, row.fulfillment_state, row.identity_released_at]),
    [[registration.list_id, 'pending', null]]
  );
}

/** An active non-office alias reservation for the mailbox, uncommitted until the wait ends. */
export async function reserveAlias(tx: postgres.TransactionSql, email: string) {
  const [{ alias }] = await tx<{ alias: string }[]>`
    SELECT public.office_mailbox_commitment(${ids.pilot}, ${email}) AS alias`;
  const list = `office-test-foreign-${randomUUID()}`;
  await tx`INSERT INTO membership_import_lists (id, tenant_id, legal_entity_id, origin, source_key,
      upload_key, upload_position, upload_list_count, upload_fingerprint, template_version,
      canonicalization_version, digest, row_count, submitted_by, submitted_at, verified_by, verified_at)
    VALUES (${list}, ${ids.pilot}, ${office.entity}, 'prior_paid_individual', 'test-source', ${list}, 1, 1,
      ${alias}, 't', 'v', ${alias}, 1, ${office.converter}, now(), ${office.converter}, now())`;
  await tx`INSERT INTO membership_import_rows (id, tenant_id, legal_entity_id, list_id, origin,
      source_row, email_alias_key, evidence_class, evidence_ref, source_paid_through)
    VALUES (${list + '-row'}, ${ids.pilot}, ${office.entity}, ${list}, 'prior_paid_individual', 1, ${alias},
      'receipt', ${evidenceRef()}, current_date + 30)`;
}

const aliasHolder = (on: postgres.Sql, email: string): Holder => ({
  on,
  hold: tx => reserveAlias(tx, email),
  end: 'rollback',
});

export async function proveSubmitAliasWait({ admin, observer, issuer, call, cast }: Logins) {
  await runSequentially(['scope', 'session'] as const, async expiry => {
    const email = `late.${expiry}@example.invalid`;
    const { scope, registration } = await issueScope(admin, issuer, {
      email,
      validFor: expiry === 'scope' ? '3 seconds' : '30 days',
    });
    const request = await submissionFor(admin, registration, email);
    const before = await submissionEffects(admin, registration);
    let deadline: string;
    if (expiry === 'scope') {
      deadline = await nearScopeDeadline(observer, scope, '1 second');
    } else {
      deadline = await deadlineIn(observer, '1 second');
      await expireSessionAt(admin, cast.recorder.session, deadline);
    }
    const outcome = await whileBlocked(
      observer,
      aliasHolder(observer, email),
      () => officeCommand(call, cast.recorder, 'submit', request).then(rows => rows[0]?.result),
      deadline
    );
    assertRefused(outcome, expiry === 'scope' ? expiredScope : expiredSession);
    assert.deepEqual(await submissionEffects(admin, registration), before, expiry);
    await renewSession(admin, cast.recorder);
  });

  // The same wait, released inside the window, applies exactly once and replays.
  const email = 'late.window@example.invalid';
  const { registration } = await issueScope(admin, issuer, { email });
  const request = await submissionFor(admin, registration, email);
  const key = randomUUID();
  const submit = () =>
    officeCommand(call, cast.recorder, 'submit', request, key).then(rows => rows[0]?.result);
  const outcome = await whileBlocked(observer, aliasHolder(observer, email), submit);
  assert.deepEqual(outcome.value, {
    outcome: 'applied',
    registrationId: registration,
    state: 'pending',
    revision: 1,
  });
  const applied = await submissionEffects(admin, registration);
  assert.deepEqual(
    [applied.receipts, applied.lists, applied.rows.length, applied.audits],
    [1, 1, 1, 1]
  );
  assertSubmitted(applied, 1);
  assert.equal((await submit())?.outcome, 'replayed');
  assert.deepEqual(await submissionEffects(admin, registration), applied);
}

/** The successor's writes, and the predecessor's alias release with them, roll back together. */
export async function proveResubmitAuditWait({ admin, observer, issuer, call, cast }: Logins) {
  const email = 'late.resubmit@example.invalid';
  const { registration } = await issueScope(admin, issuer, { email });
  const request = await submissionFor(admin, registration, email);
  await officeCommand(call, cast.recorder, 'submit', request);
  await officeCommand(call, cast.decider, 'reject', {
    registrationId: registration,
    expectedRevision: 1,
    reasonCode: 'evidence_unreadable',
  });
  const rejected = await submissionEffects(admin, registration);
  const successor = { ...request, expectedRevision: 2, evidenceRef: evidenceRef() };
  const resubmit = () =>
    officeCommand(call, cast.recorder, 'submit', successor).then(rows => rows[0]?.result);
  const holder = auditHolder(observer);
  const deadline = await deadlineIn(observer, '1 second');
  await expireSessionAt(admin, cast.recorder.session, deadline);
  assertRefused(await whileBlocked(observer, holder, resubmit, deadline), expiredSession);
  assert.deepEqual(await submissionEffects(admin, registration), rejected);
  await renewSession(admin, cast.recorder);

  const { value } = await whileBlocked(observer, holder, resubmit);
  assert.deepEqual([value?.outcome, value?.state, value?.revision], ['applied', 'pending', 3]);
  const applied = await submissionEffects(admin, registration);
  assert.deepEqual(
    [applied.receipts, applied.lists, applied.rows.length, applied.audits],
    [3, 2, 2, 2]
  );
  assertSubmitted(applied, 3);
  const predecessor = applied.rows.find(row => row.id === rejected.registration.row_id);
  assert.equal(predecessor?.fulfillment_state, 'rejected');
  assert.ok(predecessor.identity_released_at, 'the predecessor released its mailbox');
  assert.deepEqual(
    [
      ...(await admin`SELECT upload_key FROM membership_import_lists l
        JOIN office_registration_scopes s ON s.source_key = l.source_key
        JOIN office_registrations g ON g.scope_id = s.id WHERE g.id = ${registration}::uuid
        ORDER BY upload_key`),
    ],
    [1, 3].map(revision => ({ upload_key: `office_submit:${registration}:${revision}` }))
  );
}

/** A lost response is settled only by the committed receipt, under live authority. */
export async function proveLostSubmitResponse({ admin, issuer, call, cast }: Logins) {
  const email = 'late.receipt@example.invalid';
  const { scope, registration } = await issueScope(admin, issuer, { email });
  const request = await submissionFor(admin, registration, email);
  const key = randomUUID();
  await officeCommand(call, cast.recorder, 'submit', request, key);
  const committed = await submissionEffects(admin, registration);
  const receipt = async (operationKey: string) => {
    const [row] = await call<{ receipt: boolean | null }[]>`
      SELECT public.office_registration_receipt(${ids.pilot}, ${cast.recorder.id}, ${cast.recorder.session},
        ${operationKey}::uuid, 'submit', ${call.json(request)}::jsonb) AS receipt`;
    return row?.receipt;
  };
  assert.equal(await receipt(key), true);
  assert.equal(await receipt(randomUUID()), null);
  await expireSessionAt(admin, cast.recorder.session, await deadlineIn(admin, '-1 second'));
  await assert.rejects(receipt(key), expiredSession);
  await renewSession(admin, cast.recorder);
  assert.equal(await receipt(key), true);
  await issuer`SELECT public.office_scope_revoke(${scope}::uuid, 'withdrawn', NULL)`;
  await assert.rejects(receipt(key), { code: 'PO103', message: 'Office scope revoked or expired' });
  assert.deepEqual(await submissionEffects(admin, registration), committed);
}
