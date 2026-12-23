import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import {
  ids,
  otherBound,
  pilotBound,
  roleCommand,
  seedK1Session,
  withK1Login,
  type BoundTenant,
  type RoleRequest,
} from './k1-role-writer.fixture';
import { submissionFor } from './office-late-lock.fixture';
import {
  approveIdentityClass,
  attestOperators,
  issueScope,
  office,
  officeCast,
  officeCommand,
  seedOffice,
  withOfficeLogin,
} from './office-registration.fixture';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));
const denied = { code: '42501' };

async function history(admin: postgres.Sql, user: string) {
  const [row] = await admin`SELECT version, grantor_id, staff_provenance, staff_grantor_id
    FROM office_operator_role_versions WHERE user_id = ${user}`;
  return row && { ...row };
}

/** One runtime transaction with the application's own tenant settings. */
function asRuntime<T>(
  runtime: postgres.Sql,
  tenant: string,
  actor: string,
  work: (tx: postgres.TransactionSql) => Promise<T>
) {
  return runtime.begin(async tx => {
    await tx`SELECT set_config('app.current_tenant_id', ${tenant}, true),
      set_config('app.current_access_tenant_id', ${tenant}, true),
      set_config('app.current_actor_role', 'tenant_admin', true),
      set_config('app.current_actor_id', ${actor}, true)`;
    return work(tx);
  });
}

function roleAudit(
  tx: postgres.Sql | postgres.TransactionSql,
  tenant: string,
  actor: string,
  target: string,
  action: 'user.role_granted' | 'user.role_revoked',
  role: string
) {
  return tx`INSERT INTO audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata)
    VALUES (${randomUUID()}, ${tenant}, ${actor}, 'tenant_admin', ${action}, 'user', ${target},
      jsonb_build_object('role', ${role}::text, 'branchId', NULL::text)) RETURNING id`;
}

/** Role-shaped audit rows from anyone but the K1 command owner are ordinary audit rows. */
async function proveForgedAudit(admin: postgres.Sql, runtime: postgres.Sql, bound: BoundTenant) {
  const operators = [office.recorder, office.reviewer, office.decider];
  const before = await Promise.all(operators.map(user => history(admin, user)));
  assert.ok(before.every(row => row?.version === 0 && row.staff_provenance === 'owner_baseline'));
  await runSequentially(operators, async target => {
    for (const action of ['user.role_granted', 'user.role_revoked'] as const) {
      const forged = await asRuntime(runtime, bound.tenant, ids.admin2, tx =>
        roleAudit(tx, bound.tenant, ids.admin2, target, action, 'staff')
      );
      assert.equal(forged.length, 1, 'the runtime may write the audit row itself');
    }
    await roleAudit(admin, bound.tenant, ids.admin2, target, 'user.role_revoked', 'staff');
  });
  assert.deepEqual(await Promise.all(operators.map(user => history(admin, user))), before);
}

/** Outside the binding the legacy role stores and their mandatory audit work as before. */
async function proveLegacyRoles(admin: postgres.Sql, runtime: postgres.Sql, bound: BoundTenant) {
  const { away } = bound;
  const roles = async () => [
    ...(await admin`SELECT u.role, (SELECT count(*)::int FROM user_roles g WHERE g.user_id = u.id) AS grants
      FROM "user" u WHERE u.id = ${ids.foreign}`),
  ];
  await asRuntime(runtime, away, ids.operator, async tx => {
    await tx`UPDATE "user" SET role = 'promoter' WHERE id = ${ids.foreign}`;
    await tx`INSERT INTO user_roles (id, tenant_id, user_id, role)
      VALUES (${randomUUID()}, ${away}, ${ids.foreign}, 'promoter')`;
    await roleAudit(tx, away, ids.operator, ids.foreign, 'user.role_granted', 'promoter');
  });
  assert.deepEqual(await roles(), [{ role: 'promoter', grants: 1 }]);
  await asRuntime(runtime, away, ids.operator, async tx => {
    await tx`DELETE FROM user_roles WHERE user_id = ${ids.foreign}`;
    await tx`UPDATE "user" SET role = 'member' WHERE id = ${ids.foreign}`;
    await roleAudit(tx, away, ids.operator, ids.foreign, 'user.role_revoked', 'promoter');
  });
  assert.deepEqual(await roles(), [{ role: 'member', grants: 0 }]);
  const audits = await admin`SELECT id FROM audit_log WHERE entity_id = ${ids.foreign}`;
  assert.equal(audits.length, 2);
  assert.equal(await history(admin, ids.foreign), undefined);

  // Inside it both direct writes stay closed, so no unaudited mutation can bypass the capture.
  for (const write of [
    (tx: postgres.TransactionSql) =>
      tx`UPDATE "user" SET role = 'agent' WHERE id = ${office.reviewer}`,
    (tx: postgres.TransactionSql) => tx`INSERT INTO user_roles (id, tenant_id, user_id, role)
      VALUES (${randomUUID()}, ${bound.tenant}, ${office.reviewer}, 'tenant_admin')`,
  ])
    await assert.rejects(asRuntime(runtime, bound.tenant, ids.admin2, write), { code: 'PK101' });
}

/** Each applied K1 mutation advances the version once; only a staff change moves provenance. */
async function proveGenuineMutations(admin: postgres.Sql, k1: postgres.Sql, bound: BoundTenant) {
  const target = ids.clerk;
  const base = { tenant: bound.tenant, branch: bound.branch, target };
  const second = { ...base, actor: ids.admin2, session: ids.adminSession2 };
  const staffBy = (version: number, grantor: string) => ({
    version,
    grantor_id: grantor,
    staff_provenance: 'k1_grant',
    staff_grantor_id: ids.admin,
  });
  const apply = async (request: RoleRequest, expected: Record<string, unknown>) => {
    assert.equal(await roleCommand(k1, request), true);
    assert.deepEqual(await history(admin, target), expected);
  };
  assert.equal(await history(admin, target), undefined);
  const grant = { ...base, role: 'staff', key: randomUUID() };
  await apply(grant, staffBy(1, ids.admin));
  await apply(grant, staffBy(1, ids.admin)); // replay of the same key
  await apply({ ...grant, key: randomUUID() }, staffBy(1, ids.admin)); // already assigned
  const undone = new Error('role mutation rolled back');
  await assert.rejects(
    k1.begin(async tx => {
      await roleCommand(tx, { ...second, role: 'agent' });
      throw undone;
    }),
    undone
  );
  assert.deepEqual(await history(admin, target), staffBy(1, ids.admin));
  await apply({ ...second, role: 'agent' }, staffBy(2, ids.admin2));
  await apply({ ...base, role: 'staff' }, staffBy(3, ids.admin));
  await apply({ ...second, role: 'agent', operation: 'revoke' }, staffBy(4, ids.admin2));
  await apply(
    { ...second, role: 'staff', operation: 'revoke' },
    { version: 5, grantor_id: ids.admin2, staff_provenance: null, staff_grantor_id: null }
  );
}

for (const [name, bound] of [
  ['the pilot tenant', pilotBound],
  ['the other tenant', otherBound],
] as const) {
  test(`only the K1 command owner advances office role history, bound to ${name}`, async t => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return t.skip(missing);

    await withScratchDatabase(
      'office_capture',
      async (admin, _, url) => {
        await migrateJournal(admin, migrations);
        const cast = officeCast(await seedOffice(admin, bound));
        await approveIdentityClass(admin, bound.tenant);
        await withOfficeLogin(admin, url, 'scope_issuer', async issuer =>
          withOfficeLogin(admin, url, 'call', async call =>
            withK1Login(admin, url, 'runtime', async runtime => {
              await attestOperators(issuer, undefined, bound.tenant);
              const pending = async (email: string) => {
                const scope = { email, tenant: bound.tenant };
                const { registration } = await issueScope(admin, issuer, scope);
                const request = await submissionFor(admin, registration, email);
                const key = randomUUID();
                await officeCommand(call, cast.recorder, 'submit', request, key, bound.tenant);
                return () =>
                  officeCommand(
                    call,
                    cast.reviewer,
                    'verify_proof',
                    {
                      registrationId: registration,
                      expectedRevision: 1,
                      evidenceRef: request.evidenceRef,
                      sourcePaidThrough: request.sourcePaidThrough,
                    },
                    randomUUID(),
                    bound.tenant
                  );
              };
              const verify = await pending('forged.subject@example.invalid');
              const verifyLater = await pending('mutated.subject@example.invalid');
              await proveForgedAudit(admin, runtime, bound);
              assert.equal((await verify())[0]?.result.outcome, 'applied');
              await proveLegacyRoles(admin, runtime, bound);

              await withK1Login(admin, url, 'roster_call', async roster => {
                for (const login of [runtime, call, issuer, roster]) {
                  await assert.rejects(
                    login.begin(tx => tx`SET LOCAL ROLE interdomestik_k1_role_owner`),
                    denied
                  );
                  await assert.rejects(roleCommand(login, { tenant: bound.tenant }), denied);
                }
              });

              await withK1Login(admin, url, 'role_call', async k1 => {
                await proveGenuineMutations(admin, k1, bound);
                const change = {
                  tenant: bound.tenant,
                  branch: bound.branch,
                  target: office.reviewer,
                  role: 'agent',
                };
                assert.equal(await roleCommand(k1, change), true);
                assert.equal(await roleCommand(k1, { ...change, operation: 'revoke' }), true);
              });
              await seedK1Session(admin, office.reviewer, cast.reviewer.session);
              await assert.rejects(verifyLater(), {
                code: 'PO103',
                message: 'Office operator role changed since authorization',
              });
            })
          )
        );
      },
      { loopbackOnly: true }
    );
  });
}

test('only the named constraint keeps the converter from reviewing the proof', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withScratchDatabase(
    'office_separation',
    async (admin, _, url) => {
      await migrateJournal(admin, migrations);
      await seedOffice(admin);
      await approveIdentityClass(admin);
      await withOfficeLogin(admin, url, 'scope_issuer', async issuer => {
        await attestOperators(issuer, [
          office.colleague,
          office.converter,
          office.decider,
          office.verifier,
        ]);
        const issue = () =>
          issueScope(admin, issuer, { recorder: office.colleague, reviewer: office.converter });
        await assert.rejects(issue(), {
          code: '23514',
          constraint_name: 'office_registration_scope_operators_ck',
        });
        // Mutation control in this disposable database: without the constraint nothing refuses it.
        await admin`ALTER TABLE office_registration_scopes
          DROP CONSTRAINT office_registration_scope_operators_ck`;
        assert.ok((await issue()).scope);
      });
    },
    { loopbackOnly: true }
  );
});
