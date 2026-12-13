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
    tenant: ids.other,
    target: ids.protected,
    operation: 'revoke',
    role: 'branch_manager',
  } as const;
  const delegation = randomUUID();
  await assert.rejects(roleCommand(command, { ...op, tenant: ids.pilot }), refuse);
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
  const delegated = { ...op, delegation, key: randomUUID() };
  assert.equal(await roleCommand(command, delegated), true);
  assert.equal(await roleCommand(command, { ...delegated, tenant: null }, true), true);
  await assert.rejects(
    roleCommand(command, { ...delegated, session: ids.adminSession }, true),
    refuse
  );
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
  const shortApproval = await issueOperatorApproval(1.3);
  await assert.rejects(
    inLockOrder(
      admin,
      approver,
      async tx => {
        const locked =
          await tx`SELECT id FROM pilot_role_delegations WHERE id = ${shortApproval} FOR UPDATE`;
        assert.equal(locked.length, 1);
      },
      () => roleCommand(command, { ...op, delegation: shortApproval }),
      async () => {
        const [delegation] = await admin`SELECT expires_at > clock_timestamp() AS live
          FROM pilot_role_delegations WHERE id = ${shortApproval}`;
        assert.equal(
          delegation.live,
          true,
          'delegation must be live when the lock wait is observed'
        );
        await admin`SELECT pg_sleep_until(expires_at + interval '20 milliseconds')
          FROM pilot_role_delegations WHERE id = ${shortApproval}`;
      }
    ),
    refuse
  );

  await proveK1Roster(admin, approver, roster);
}

export async function proveK1Roster(
  admin: postgres.Sql,
  approver: postgres.Sql,
  roster: postgres.Sql
) {
  const refuse = { code: 'PK103' };
  const entity = 'k1-test-entity';
  const listId = 'k1-test-list';
  const rosterId = 'k1-test-import-row';
  const listDigest = 'a'.repeat(64);
  const approval = randomUUID();
  const newUser = 'test-approved-k1-member';
  const email = 'test-approved-k1-member@example.invalid';
  const provision = (name: string) => roster`SELECT public.k1_provision_roster_member(
  ${ids.pilot}, ${rosterId}, ${approval}::uuid, ${newUser}, ${name}, ${email}) AS assigned`;
  async function denied(name = 'Approved') {
    await assert.rejects(provision(name), refuse);
    assert.equal((await admin`SELECT id FROM "user" WHERE id = ${newUser}`).length, 0);
    assert.deepEqual(
      (await admin`SELECT consumed_at FROM pilot_role_roster_approvals WHERE id = ${approval}`)[0],
      { consumed_at: null }
    );
  }
  await approver`INSERT INTO pilot_role_roster_approvals
  (id, roster_id, approval_ref, tenant_id, branch_id, user_id, decision_digest)
  VALUES (${approval}, ${rosterId}, 'test', ${ids.pilot}, ${ids.branch}, ${newUser},
    encode(sha256(convert_to(jsonb_build_array(
      ${ids.pilot}::text, ${ids.branch}::text, ${entity}::text, ${listId}::text, ${listDigest}::text,
      ${rosterId}::text, ${newUser}::text, 'Approved', ${email}::text)::text, 'UTF8')), 'hex'))`;
  await denied();
  await admin`INSERT INTO tenant_settings (id, tenant_id, category, key, value)
    VALUES ('k1-sales', ${ids.pilot}, 'pilot', 'new_sales', '{"enabled":true,"revision":1}')`;
  await denied();
  await admin`INSERT INTO legal_entities (id, tenant_id, legal_name, country_code, is_active)
    VALUES (${entity}, ${ids.pilot}, 'K1 synthetic entity', 'MK', false)`;
  await admin.begin(async tx => {
    await tx`INSERT INTO membership_import_lists (
    id, tenant_id, legal_entity_id, origin, source_key, upload_key, upload_position, upload_list_count,
    upload_fingerprint, template_version, canonicalization_version, digest, row_count,
    submitted_by, submitted_at, verified_by, verified_at
  ) VALUES (${listId}, ${ids.pilot}, ${entity}, 'prior_paid_individual', 'test-source', 'test-upload',
    1, 1, ${listDigest}, 'test-template', 'test-version', ${listDigest}, 1,
    ${ids.admin}, now(), ${ids.admin}, now())`;
    await tx`INSERT INTO membership_import_rows (
    id, tenant_id, legal_entity_id, list_id, origin, source_row, email_alias_key,
    evidence_class, evidence_ref, source_paid_through
  ) VALUES (${rosterId}, ${ids.pilot}, ${entity}, ${listId}, 'prior_paid_individual', 1, ${listDigest},
    'receipt', ${'receipt:' + randomUUID()}, current_date + 30)`;
  });
  await denied();
  await admin`UPDATE membership_import_lists SET decision = 'approved', decided_by = ${ids.admin2},
    decided_at = now(), decided_digest = digest WHERE id = ${listId}`;
  await denied();
  await admin`UPDATE legal_entities SET is_active = true WHERE id = ${entity}`;
  await admin`UPDATE tenant_settings SET value = '{"enabled":false,"revision":2}' WHERE id = 'k1-sales'`;
  await denied();
  await admin`UPDATE tenant_settings SET value = '{"enabled":true,"revision":"3"}' WHERE id = 'k1-sales'`;
  await denied();
  await admin`UPDATE tenant_settings SET value = '{"enabled":true,"revision":4}' WHERE id = 'k1-sales'`;
  await denied('Wrong record');
  assert.equal((await provision('Approved'))[0]?.assigned, newUser);
  assert.deepEqual(
    (
      await admin`SELECT role, tenant_id, branch_id, tenant_classification_pending FROM "user" WHERE id = ${newUser}`
    )[0],
    {
      role: 'member',
      tenant_id: ids.pilot,
      branch_id: ids.branch,
      tenant_classification_pending: false,
    }
  );
  assert.deepEqual(
    (
      await admin`SELECT consumed_at IS NOT NULL AS consumed
    FROM pilot_role_roster_approvals WHERE id = ${approval}`
    )[0],
    { consumed: true }
  );
  await assert.rejects(provision('Approved'), refuse);
}
