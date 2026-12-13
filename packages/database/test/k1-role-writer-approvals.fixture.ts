import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { ids, inLockOrder, roleCommand } from './k1-role-writer.fixture';

export async function proveK1Approvals(
  admin: postgres.Sql,
  command: postgres.Sql,
  approver: postgres.Sql,
  roster: postgres.Sql
) {
  const refuse = { code: 'PK103' };
  const op = {
    actor: ids.operator,
    session: ids.operatorSession,
    target: ids.protected,
    operation: 'revoke',
    role: 'branch_manager',
  } as const;
  const delegation = randomUUID();
  await assert.rejects(roleCommand(command, op), refuse);
  await assert.rejects(command`INSERT INTO pilot_role_delegations DEFAULT VALUES`, {
    code: '42501',
  });
  await assert.rejects(
    approver`INSERT INTO pilot_role_delegations
  (id, tenant_id, actor_id, session_id, purpose, approval_ref, expires_at) VALUES
  (${delegation}, ${ids.pilot}, ${ids.operator}, ${ids.operatorSession},
   'other_purpose', 'test', now() + interval '5 minutes')`,
    { code: '23514' }
  );
  await approver`INSERT INTO pilot_role_delegations
  (id, tenant_id, actor_id, session_id, purpose, approval_ref, expires_at) VALUES
  (${delegation}, ${ids.pilot}, ${ids.operator}, ${ids.operatorSession},
   'pilot_role_management', 'test', now() + interval '5 minutes')`;
  assert.equal(await roleCommand(command, { ...op, delegation }), true);
  const [primary] = await admin`SELECT role FROM "user" WHERE id = ${ids.protected}`;
  assert.equal(primary.role, 'member');
  await approver`UPDATE pilot_role_delegations SET revoked_at = now() WHERE id = ${delegation}`;
  await assert.rejects(roleCommand(command, { ...op, operation: 'grant', delegation }), refuse);

  async function issueOperatorApproval(expiresInSeconds: number) {
    const issued = randomUUID();
    await approver`INSERT INTO pilot_role_delegations
    (id, tenant_id, actor_id, session_id, purpose, approval_ref, expires_at) VALUES
    (${issued}, ${ids.pilot}, ${ids.operator}, ${ids.operatorSession}, 'pilot_role_management',
    'test', clock_timestamp() + ${expiresInSeconds} * interval '1 second')`;
    return issued;
  }
  const mutationFirst = await issueOperatorApproval(30);
  const operatorGrant = { ...op, operation: 'grant' } as const;
  assert.equal(
    (
      await inLockOrder(
        admin,
        command,
        tx => roleCommand(tx, { ...operatorGrant, delegation: mutationFirst }),
        () =>
          approver`UPDATE pilot_role_delegations SET revoked_at = now() WHERE id = ${mutationFirst} RETURNING id`
      )
    ).length,
    1
  );
  const revocationFirst = await issueOperatorApproval(30);
  await assert.rejects(
    inLockOrder(
      admin,
      approver,
      tx => tx`UPDATE pilot_role_delegations SET revoked_at = now() WHERE id = ${revocationFirst}`,
      () => roleCommand(command, { ...op, delegation: revocationFirst })
    ),
    refuse
  );
  const shortApproval = await issueOperatorApproval(0.7);
  await assert.rejects(
    inLockOrder(
      admin,
      approver,
      tx => tx`SELECT id FROM pilot_role_delegations WHERE id = ${shortApproval} FOR UPDATE`,
      () => roleCommand(command, { ...op, delegation: shortApproval }),
      () => admin`SELECT pg_sleep(0.8)`
    ),
    refuse
  );

  const rosterId = 'test-roster';
  const approval = randomUUID();
  const newUser = 'test-approved-k1-member';
  const email = 'test-approved-k1-member@example.invalid';
  const provision = (name: string) => roster`SELECT public.k1_provision_roster_member(
  ${ids.pilot}, ${rosterId}, ${approval}::uuid, ${newUser}, ${name}, ${email}) AS assigned`;
  await assert.rejects(provision('Approved'), refuse);
  await approver`INSERT INTO pilot_role_roster_approvals
  (id, roster_id, approval_ref, tenant_id, branch_id, user_id, decision_digest)
  VALUES (${approval}, ${rosterId}, 'test', ${ids.pilot}, ${ids.branch}, ${newUser},
    encode(sha256(convert_to(jsonb_build_array(
      ${ids.pilot}::text, ${ids.branch}::text, ${rosterId}::text, ${newUser}::text,
      'Approved', ${email}::text)::text, 'UTF8')), 'hex'))`;
  await assert.rejects(provision('Wrong record'), refuse);
  assert.equal((await provision('Approved'))[0]?.assigned, newUser);
  await assert.rejects(provision('Approved'), refuse);
}
