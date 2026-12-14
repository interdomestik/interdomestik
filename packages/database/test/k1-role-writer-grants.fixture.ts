import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { ids, roleCommand, seedK1Session } from './k1-role-writer.fixture';

export async function proveDelegatedAdminGrant(
  admin: postgres.Sql,
  command: postgres.Sql,
  delegation: string
) {
  assert.equal(await roleCommand(command, { role: 'staff' }), true);
  const oldSession = await seedK1Session(admin, ids.member);
  const promotion = {
    actor: ids.operator,
    session: ids.operatorSession,
    delegation,
    role: 'tenant_admin',
    branch: null,
  } as const;
  assert.equal(await roleCommand(command, promotion), true);
  const memberRoles = () => admin`SELECT u.role, u.branch_id, g.branch_id AS grant_branch
    FROM "user" u JOIN user_roles g ON (g.tenant_id, g.user_id, g.role) = (u.tenant_id, u.id, u.role)
    WHERE (u.tenant_id, u.id) = (${ids.pilot}, ${ids.member})`;
  assert.deepEqual(
    [...(await memberRoles())],
    [{ role: 'tenant_admin', branch_id: ids.branch, grant_branch: null }]
  );
  assert.equal((await admin`SELECT id FROM "session" WHERE id = ${oldSession}`).length, 0);

  const staffGrant = { actor: ids.member, target: ids.protected, role: 'staff' } as const;
  await assert.rejects(roleCommand(command, { ...staffGrant, session: oldSession }), {
    code: 'PK103',
  });
  const session = await seedK1Session(admin, ids.member);
  await assert.rejects(roleCommand(command, { ...staffGrant, session, target: ids.foreign }), {
    code: 'PK103',
  });
  assert.equal(await roleCommand(command, { ...staffGrant, session }), true);
  assert.equal(await roleCommand(command, { ...staffGrant, session, operation: 'revoke' }), true);

  assert.equal(await roleCommand(command, { ...promotion, operation: 'revoke' }), true);
  assert.deepEqual(
    [...(await memberRoles())],
    [{ role: 'staff', branch_id: ids.branch, grant_branch: ids.branch }]
  );
  assert.equal((await admin`SELECT id FROM "session" WHERE id = ${session}`).length, 0);
  assert.equal(await roleCommand(command, { role: 'staff', operation: 'revoke' }), true);
}

export async function provePrimaryOnlyAgentAssignments(
  admin: postgres.Sql,
  command: postgres.Sql,
  delegation: string
) {
  const primary = async (target: string) => {
    const [row] = await admin`SELECT role, branch_id FROM "user"
      WHERE (tenant_id, id) = (${ids.pilot}, ${target})`;
    return row;
  };
  const assignments = async (target: string) => [
    ...(await admin`SELECT id, role, branch_id, tenant_id FROM user_roles
      WHERE user_id = ${target} ORDER BY role`),
  ];
  const agent = { role: 'agent', branch_id: ids.branch };
  const regrant = { target: ids.primaryRegrantAgent, role: 'agent', key: randomUUID() } as const;
  assert.deepEqual(await primary(regrant.target), agent);
  assert.deepEqual(await assignments(regrant.target), []);
  assert.equal(await roleCommand(command, regrant), true);
  const materialized = await assignments(regrant.target);
  assert.deepEqual(
    materialized.map(({ role, branch_id, tenant_id }) => ({ role, branch_id, tenant_id })),
    [{ ...agent, tenant_id: ids.pilot }]
  );
  assert.equal(await roleCommand(command, regrant), true);
  assert.equal(await roleCommand(command, { ...regrant, key: randomUUID() }), true);
  assert.deepEqual(await assignments(regrant.target), materialized);
  assert.deepEqual(await primary(regrant.target), agent);

  const promote = {
    actor: ids.operator,
    session: ids.operatorSession,
    delegation,
    target: ids.primaryPromoteAgent,
    role: 'branch_manager',
  } as const;
  const manager = { role: 'branch_manager', branch_id: ids.branch };
  assert.deepEqual(await primary(promote.target), agent);
  assert.deepEqual(await assignments(promote.target), []);
  assert.equal(await roleCommand(command, promote), true);
  assert.deepEqual(await primary(promote.target), manager);
  const promotedAssignments = await assignments(promote.target);
  assert.deepEqual(
    promotedAssignments.map(({ role, branch_id, tenant_id }) => ({ role, branch_id, tenant_id })),
    [
      { ...agent, tenant_id: ids.pilot },
      { ...manager, tenant_id: ids.pilot },
    ]
  );
  assert.equal(await roleCommand(command, { ...promote, operation: 'revoke' }), true);
  assert.deepEqual(await primary(promote.target), agent);
  assert.deepEqual(await assignments(promote.target), promotedAssignments.slice(0, 1));
}
