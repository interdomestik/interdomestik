import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import {
  proveDelegatedAdminGrant,
  provePrimaryOnlyAgentAssignments,
} from './k1-role-writer-grants.fixture';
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
  await provePrimaryOnlyAgentAssignments(admin, command, delegation);
  await proveDelegatedAdminGrant(admin, command, delegation);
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
  const entity = 'k1-test-entity';
  const digestFor = (list: string) => createHash('sha256').update(list).digest('hex');
  const origin = 'prior_paid_individual';
  const name = 'Approved';
  const candidate = (suffix: string) => ({
    approval: randomUUID(),
    user: `k1-test-member-${suffix}`,
    email: `k1-test-member-${suffix}@example.invalid`,
  });
  const first = candidate('first');
  const second = candidate('second');

  const issue = (listId: string, row: string, member: typeof first) => approver`
    INSERT INTO pilot_role_roster_approvals
    (id, roster_id, approval_ref, tenant_id, branch_id, user_id, decision_digest)
    VALUES (${member.approval}, ${row}, 'test', ${ids.pilot}, ${ids.branch}, ${member.user},
    encode(sha256(convert_to(jsonb_build_array(
      ${ids.pilot}::text, ${ids.branch}::text, ${entity}::text, ${listId}::text, ${digestFor(listId)}::text,
      ${row}::text, ${member.user}::text, ${name}::text, ${member.email}::text)::text, 'UTF8')), 'hex'))`;
  const provision = (
    row: string,
    member: typeof first,
    presentedName = name,
    sql: postgres.Sql | postgres.TransactionSql = roster
  ) => sql`
    SELECT public.k1_provision_roster_member(${ids.pilot}, ${row}, ${member.approval}::uuid,
      ${member.user}, ${presentedName}, ${member.email}) AS assigned`;
  const approvalState = (member: typeof first) => admin`
    SELECT consumed_at IS NOT NULL AS consumed FROM pilot_role_roster_approvals
    WHERE id = ${member.approval}`;
  const binding = (row: string) => admin`
    SELECT member_user_id, member_verified_at IS NOT NULL AS verified, fulfillment_state
    FROM membership_import_rows WHERE id = ${row}`;
  async function denied(row: string, member: typeof first, message: string, presentedName = name) {
    await assert.rejects(provision(row, member, presentedName), { code: 'PK103', message });
    assert.equal((await admin`SELECT id FROM "user" WHERE id = ${member.user}`).length, 0);
    assert.deepEqual([...(await approvalState(member))], [{ consumed: false }]);
    assert.deepEqual(
      [...(await binding(row))],
      [{ member_user_id: null, verified: false, fulfillment_state: 'pending' }]
    );
  }

  async function seedApprovedList(suffix: string, member: typeof first) {
    const list = `k1-test-list-${suffix}`;
    const row = `k1-test-import-row-${suffix}`;
    const listDigest = digestFor(list);
    await admin.begin(async tx => {
      await tx`INSERT INTO membership_import_lists (
        id, tenant_id, legal_entity_id, origin, source_key, upload_key, upload_position, upload_list_count,
        upload_fingerprint, template_version, canonicalization_version, digest, row_count,
        submitted_by, submitted_at, verified_by, verified_at
      ) VALUES (${list}, ${ids.pilot}, ${entity}, ${origin}, 'test-source', ${list},
        1, 1, ${listDigest}, 'test-template', 'test-version', ${listDigest}, 1,
        ${ids.admin}, now(), ${ids.admin}, now())`;
      await tx`INSERT INTO membership_import_rows (
        id, tenant_id, legal_entity_id, list_id, origin, source_row, email_alias_key,
        evidence_class, evidence_ref, source_paid_through
      ) VALUES (${row}, ${ids.pilot}, ${entity}, ${list}, ${origin}, 1, ${listDigest},
        'receipt', ${'receipt:' + randomUUID()}, current_date + 30)`;
      await tx`UPDATE membership_import_lists SET decision = 'approved', decided_by = ${ids.admin2},
        decided_at = now(), decided_digest = digest WHERE id = ${list}`;
      await tx`INSERT INTO membership_prior_paid_list_revisions (
        tenant_id, legal_entity_id, list_id, origin, digest, revision, event_kind, actor_user_id, occurred_at
      ) SELECT tenant_id, legal_entity_id, id, origin, digest, 1, 'approved', decided_by, decided_at
        FROM membership_import_lists WHERE id = ${list}`;
    });
    await issue(list, row, member);
    return { list, row };
  }

  await admin`INSERT INTO legal_entities (id, tenant_id, legal_name, country_code, is_active)
    VALUES (${entity}, ${ids.pilot}, 'K1 synthetic entity', 'MK', true)`;
  const { list, row } = await seedApprovedList('first', first);
  await denied(row, first, 'K1 new sales closed');
  await admin`INSERT INTO tenant_settings (id, tenant_id, category, key, value)
    VALUES ('k1-sales', ${ids.pilot}, 'pilot', 'new_sales', '{"enabled":false,"revision":1}')`;
  await denied(row, first, 'K1 new sales closed');
  await admin`UPDATE tenant_settings SET value = '{"enabled":true,"revision":"2"}' WHERE id = 'k1-sales'`;
  await denied(row, first, 'K1 new sales closed');
  await admin`UPDATE tenant_settings SET value = '{"enabled":true,"revision":3}' WHERE id = 'k1-sales'`;

  await assert.rejects(
    roster`SELECT public.k1_prior_paid_roster_approved(${ids.pilot}, ${entity}, ${list}, ${origin}, ${digestFor(list)})`,
    { code: '42501' }
  );
  await assert.rejects(roster`SELECT revision FROM public.membership_prior_paid_list_revisions`, {
    code: '42501',
  });

  const [{ role }] = await roster<{ role: string }[]>`SELECT current_user AS role`;
  const rollback = new Error('Restore migration ownership after the no-bypass proof');
  await assert.rejects(
    admin.begin(async tx => {
      await tx`CREATE ROLE k1_no_bypass_proof NOLOGIN NOSUPERUSER NOBYPASSRLS`;
      await tx`ALTER TABLE public.membership_prior_paid_list_revisions OWNER TO k1_no_bypass_proof`;
      await tx`ALTER FUNCTION public.k1_prior_paid_roster_approved(text, text, text, text, text)
        OWNER TO k1_no_bypass_proof`;
      // The PUBLIC revision read policy references these relations under the caller.
      await tx`GRANT SELECT ON public."user", public.legal_entities, public.membership_import_lists,
        public.membership_import_assignments TO k1_no_bypass_proof`;
      await tx`SET LOCAL ROLE ${tx(role)}`;
      await assert.rejects(provision(row, first, name, tx), {
        code: 'PK103',
        message: 'K1 latest roster revision is not approved',
      });
      throw rollback;
    }),
    error => error === rollback
  );
  assert.deepEqual([...(await approvalState(first))], [{ consumed: false }]);
  assert.equal((await admin`SELECT id FROM "user" WHERE id = ${first.user}`).length, 0);

  await admin`UPDATE legal_entities SET is_active = false WHERE id = ${entity}`;
  await denied(row, first, 'K1 roster entity refused');
  await admin`UPDATE legal_entities SET is_active = true WHERE id = ${entity}`;
  await admin`UPDATE membership_import_lists SET decision = NULL, decided_by = NULL,
    decided_at = NULL, decided_digest = NULL WHERE id = ${list}`;
  await denied(row, first, 'K1 approved roster list required');
  await admin`UPDATE membership_import_lists l SET decision = 'approved', decided_by = j.actor_user_id,
    decided_at = j.occurred_at, decided_digest = j.digest
    FROM membership_prior_paid_list_revisions j WHERE l.id = ${list} AND j.list_id = l.id AND j.revision = 1`;
  // Change only the decision. The decided digest and journal approval still match.
  await admin`UPDATE membership_import_lists SET decision = 'rejected' WHERE id = ${list}`;
  await denied(row, first, 'K1 approved roster list required');
  await admin`UPDATE membership_import_lists SET decision = 'approved' WHERE id = ${list}`;
  await denied(row, first, 'K1 roster approval absent, mismatched or consumed', 'Wrong record');

  const duplicate = { code: '23505', constraint_name: 'pilot_role_roster_row_uq' };
  await assert.rejects(issue(list, row, second), duplicate);
  assert.equal((await provision(row, first))[0]?.assigned, first.user);
  assert.deepEqual(
    (
      await admin`SELECT role, tenant_id, branch_id, tenant_classification_pending FROM "user" WHERE id = ${first.user}`
    )[0],
    {
      role: 'member',
      tenant_id: ids.pilot,
      branch_id: ids.branch,
      tenant_classification_pending: false,
    }
  );
  assert.deepEqual([...(await approvalState(first))], [{ consumed: true }]);
  const firstBinding = [
    { member_user_id: first.user, verified: true, fulfillment_state: 'pending' },
  ];
  assert.deepEqual([...(await binding(row))], firstBinding);
  await assert.rejects(issue(list, row, second), duplicate);
  await runSequentially([first, second], async member => {
    await assert.rejects(provision(row, member), {
      code: 'PK103',
      message: 'K1 roster row refused',
    });
  });
  assert.deepEqual([...(await approvalState(second))], []);
  assert.equal((await admin`SELECT id FROM "user" WHERE id = ${second.user}`).length, 0);
  assert.deepEqual([...(await binding(row))], firstBinding);

  const revoked = candidate('revoked');
  const revokedRoster = await seedApprovedList('revoked', revoked);
  await admin`INSERT INTO membership_prior_paid_list_revisions (
    tenant_id, legal_entity_id, list_id, origin, digest, revision, event_kind, predecessor_revision,
    actor_user_id, occurred_at, reason_code
  ) SELECT tenant_id, legal_entity_id, list_id, origin, digest, 2, 'revoked', 1,
      actor_user_id, greatest(clock_timestamp(), occurred_at), 'approval_withdrawn'
    FROM membership_prior_paid_list_revisions WHERE list_id = ${revokedRoster.list} AND revision = 1`;
  await denied(revokedRoster.row, revoked, 'K1 latest roster revision is not approved');
}
