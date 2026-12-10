import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { quoteIdentifier, TEST_DB_ROLE } from './rls-test-connection';

/** True for the permission refusal (SQLSTATE 42501) of the audit_log insert, however wrapped. */
export function auditInsertRefused(error: unknown): boolean {
  for (let e = error as { code?: unknown; message?: unknown; cause?: unknown } | undefined; e;) {
    if (e.code === '42501' && String(e.message).includes('audit_log')) return true;
    e = e.cause as typeof e;
  }
  return false;
}

type Create = (actor: never, input: never) => Promise<{ success: boolean }>;

/** A refused audit insert rolls back the request and its member notice; a created one is audited. */
export async function assertAudit(
  admin: postgres.Sql,
  create: Create,
  actor: unknown,
  input: object,
  [member, requestId]: [string, string]
) {
  const refused = { ...input, correlationId: randomUUID() };
  const notices = async () =>
    (await admin`select id from notifications where user_id = ${member}`).length;
  const noticesBefore = await notices();
  await admin.unsafe(`revoke insert on "audit_log" from ${quoteIdentifier(TEST_DB_ROLE)}`);
  try {
    await assert.rejects(create(actor as never, refused as never), auditInsertRefused);
  } finally {
    await admin.unsafe(`grant insert on "audit_log" to ${quoteIdentifier(TEST_DB_ROLE)}`);
  }
  assert.equal(
    (
      await admin`select id from claim_information_requests
        where correlation_id = ${refused.correlationId}`
    ).length,
    0
  );
  assert.equal(await notices(), noticesBefore);
  // The request created earlier carries its own audit row, written in its transaction.
  assert.equal(
    (
      await admin`select id from audit_log
        where action = 'claim_information_request.created' and entity_id = ${requestId}`
    ).length,
    1
  );
}
