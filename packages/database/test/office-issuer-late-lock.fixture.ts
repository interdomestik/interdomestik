import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { ids, roleCommand } from './k1-role-writer.fixture';
import {
  assertRefused,
  auditHolder,
  deadlineIn,
  expiredScope,
  whileBlocked,
  type Holder,
} from './office-late-lock.fixture';
import { issueScope, office } from './office-registration.fixture';

export type IssuerLogins = Readonly<{
  admin: postgres.Sql;
  observer: postgres.Sql;
  issuer: postgres.Sql;
  k1: postgres.Sql;
  approver: postgres.Sql;
}>;

/** Counts of every row a scope issuance writes, across the scratch database. */
export async function issuances(admin: postgres.Sql) {
  const [row] = await admin<Record<string, number>[]>`SELECT
    (SELECT count(*)::int FROM office_registration_scopes) AS scopes,
    (SELECT count(*)::int FROM office_registrations) AS registrations,
    (SELECT count(*)::int FROM membership_import_assignments) AS assignments,
    (SELECT count(*)::int FROM audit_log WHERE action = 'office_registration.scope_issued') AS audits`;
  assert.ok(row);
  return { ...row };
}

export const issued = (before: Awaited<ReturnType<typeof issuances>>, scopes: number) => ({
  scopes: before.scopes! + scopes,
  registrations: before.registrations! + scopes,
  assignments: before.assignments! + 2 * scopes,
  audits: before.audits! + scopes,
});

/** B1: no wait on the mailbox index, the entity or the audit row carries issuance past its deadline. */
export async function proveIssueDeadline({ admin, observer, issuer }: IssuerLogins) {
  const competing = (email: string, end: Holder['end']): Holder => ({
    on: issuer,
    hold: tx => issueScope(admin, tx, { email }),
    end,
  });
  const entity: Holder = {
    on: observer,
    hold: tx => tx`SELECT id FROM legal_entities WHERE id = ${office.entity} FOR UPDATE`,
    end: 'commit',
  };
  await runSequentially(['mailbox', 'entity', 'audit'] as const, async wait => {
    const holderFor = (email: string) =>
      ({ mailbox: competing(email, 'rollback'), entity, audit: auditHolder(observer) })[wait];
    const late = `issue.late.${wait}@example.invalid`;
    const before = await issuances(admin);
    const deadline = await deadlineIn(observer, '1 second');
    assertRefused(
      await whileBlocked(
        observer,
        holderFor(late),
        () => issueScope(admin, issuer, { email: late, validUntil: deadline }),
        deadline
      ),
      expiredScope
    );
    assert.deepEqual(await issuances(admin), before, wait);

    const timely = `issue.timely.${wait}@example.invalid`;
    const outcome = await whileBlocked(observer, holderFor(timely), () =>
      issueScope(admin, issuer, { email: timely })
    );
    assert.equal(outcome.error, undefined);
    assert.deepEqual(await issuances(admin), issued(before, 1), wait);
  });

  const email = 'issue.competing@example.invalid';
  const before = await issuances(admin);
  const conflict = await whileBlocked(observer, competing(email, 'commit'), () =>
    issueScope(admin, issuer, { email })
  );
  const { code, constraint_name } = (conflict.error ?? {}) as Record<string, string>;
  assert.deepEqual([code, constraint_name], ['23505', 'office_registration_scopes_mailbox_uq']);
  assert.deepEqual(await issuances(admin), issued(before, 1));
}

async function revocation(admin: postgres.Sql, scope: string) {
  const [row] = await admin`SELECT s.revoked_at IS NOT NULL AS revoked,
      (SELECT coalesce(jsonb_agg(jsonb_build_array(a.revoked_at IS NOT NULL, a.revoked_by,
        a.valid_until = s.valid_until) ORDER BY a.capacity), '[]')
        FROM membership_import_assignments a WHERE a.source_key = s.source_key) AS assignments,
      (SELECT coalesce(jsonb_agg(l.metadata->'requestedBy'), '[]') FROM audit_log l
        JOIN office_registrations g ON g.id::text = l.entity_id
        WHERE g.scope_id = s.id AND l.action = 'office_registration.scope_revoked') AS requests
    FROM office_registration_scopes s WHERE s.id = ${scope}::uuid`;
  return { ...row };
}

const unrevoked = {
  revoked: false,
  assignments: new Array(2).fill([false, null, true]),
  requests: [],
};
const revokedBy = (user: string) => ({
  revoked: true,
  assignments: new Array(2).fill([true, user, true]),
  requests: [user],
});

/** The delegated super administrator's grant of `target`'s tenant administrator role. */
export async function delegatedAdminRole(approver: postgres.Sql, target: string) {
  const delegation = randomUUID();
  await approver`INSERT INTO pilot_role_delegations
    (id, tenant_id, actor_id, session_id, purpose, approval_ref, expires_at) VALUES
    (${delegation}, ${ids.pilot}, ${ids.operator}, ${ids.operatorSession},
     'pilot_role_management', 'test', now() + interval '5 minutes')`;
  return {
    actor: ids.operator,
    session: ids.operatorSession,
    delegation,
    target,
    role: 'tenant_admin',
    branch: null,
  } as const;
}

/** B2: the named requester stays a tenant administrator until the revocation commits. */
export async function proveRevokeRequester({
  admin,
  observer,
  issuer,
  k1,
  approver,
}: IssuerLogins) {
  const requester = ids.admin2;
  const scopes: string[] = [];
  await runSequentially(['held', 'raced', 'owner'], async name => {
    const { scope } = await issueScope(admin, issuer, { email: `revoke.${name}@example.invalid` });
    scopes.push(scope);
  });
  const [held, raced, owner] = scopes as [string, string, string];
  const adminRole = await delegatedAdminRole(approver, requester);
  const demote = (on: postgres.Sql | postgres.TransactionSql) =>
    roleCommand(on, { ...adminRole, operation: 'revoke' });
  const revoke = (on: postgres.Sql | postgres.TransactionSql, scope: string, by: string | null) =>
    on`SELECT public.office_scope_revoke(${scope}::uuid, 'withdrawn', ${by}) AS revoked`;

  // Revocation first: its share lock on the requester outlasts the command. The assignment's
  // foreign key alone holds only a key share, which would admit this probe and the demotion.
  const demoted = await whileBlocked(
    observer,
    {
      on: issuer,
      hold: async tx => {
        await revoke(tx, held, requester);
        await assert.rejects(
          admin`SELECT id FROM "user" WHERE id = ${requester} FOR NO KEY UPDATE NOWAIT`,
          { code: '55P03' }
        );
      },
      end: 'commit',
    },
    () => demote(k1)
  );
  assert.equal(demoted.value, true);
  assert.deepEqual(await revocation(admin, held), revokedBy(requester));
  assert.equal(await roleCommand(k1, adminRole), true);

  // Demotion first: the waiting revocation sees the committed role and is refused whole.
  const refused = { code: 'PO103', message: 'Office revocation requester refused' };
  const stale = await whileBlocked(observer, { on: k1, hold: demote, end: 'commit' }, () =>
    revoke(issuer, raced, requester)
  );
  assertRefused(stale, refused);
  assert.deepEqual(await revocation(admin, raced), unrevoked);

  // An administrator of the other tenant is no requester here; a live one of this tenant is.
  await admin`UPDATE "user" SET role = 'tenant_admin' WHERE id = ${ids.foreign}`;
  await assert.rejects(revoke(issuer, raced, ids.foreign), refused);
  assert.deepEqual(await revocation(admin, raced), unrevoked);
  await revoke(issuer, raced, ids.admin);
  assert.deepEqual(await revocation(admin, raced), revokedBy(ids.admin));

  // Owner-only revocation names nobody and leaves the assignments on their own schedule.
  await revoke(issuer, owner, null);
  assert.deepEqual(await revocation(admin, owner), {
    ...unrevoked,
    revoked: true,
    requests: [null],
  });
}
