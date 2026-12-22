import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { inReleaseTransaction } from '../src/release-journal-ledger';
import { verifyK1ExpandShape } from '../src/release-k1-owner-admission';
import { proveK1Approvals } from './k1-role-writer-approvals.fixture';
import { migrateJournalThrough } from './journal-prefix.support';
import {
  ids,
  inLockOrder,
  proveK1SixthRoleOrders,
  roleCommand,
  seedK1,
  seedK1Session,
  withK1Login,
  type RoleRequest,
} from './k1-role-writer.fixture';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));
const refuse = { code: 'PK103' };
const closed = { code: 'PK101' };

test('K1 upgrade preserves the predecessor and gates both pilot role stores under real logins', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withScratchDatabase('k1_roles', async (admin, _, url) => {
    await migrateJournalThrough(admin, migrations, '0125_wp08_dormant_payment_facts');
    await seedK1(admin);
    await admin`INSERT INTO user_roles (id, tenant_id, user_id, role)
      VALUES ('k1-fixture-extra-admin', ${ids.pilot}, ${ids.clerk}, 'tenant_admin')`;
    await migrateJournal(admin, migrations);
    const catalog = await admin.reserve();
    try {
      await verifyK1ExpandShape(catalog, 129);
      await assert.rejects(
        inReleaseTransaction(catalog, async tx => {
          await tx`ALTER TABLE public.user_roles DISABLE TRIGGER k1_grants_legacy_close`;
          await verifyK1ExpandShape(tx, 129);
        }),
        /K1_EXPAND_SCHEMA_DIVERGENT/u
      );
    } finally {
      catalog.release();
    }

    await withK1Login(admin, url, 'runtime', async (runtime, runtimeRole) =>
      withK1Login(admin, url, 'role_call', async command =>
        withK1Login(admin, url, 'approval', async approver =>
          withK1Login(admin, url, 'roster_call', async roster => {
            const activate = () =>
              admin`INSERT INTO pilot_role_binding VALUES (true, ${ids.pilot}, ${ids.branch})`;
            const scopedRuntime = (write: 'primary' | 'grant' = 'primary') =>
              runtime.begin(async tx => {
                await tx`SELECT set_config('app.current_tenant_id', ${ids.pilot}, true),
                set_config('app.current_access_tenant_id', ${ids.pilot}, true),
                set_config('app.current_actor_role', 'tenant_admin', true),
                set_config('app.current_actor_id', ${ids.admin}, true),
                set_config('app.k1_command_owner', 'interdomestik_k1_role_owner', true)`;
                if (write === 'grant')
                  return tx`INSERT INTO user_roles (id, tenant_id, user_id, role)
                  VALUES ('k1-forged-runtime-grant', ${ids.pilot}, ${ids.member}, 'tenant_admin') RETURNING id`;
                return tx`UPDATE "user" SET role = 'staff', branch_id = ${ids.branch}
                WHERE id = ${ids.member} RETURNING id`;
              });

            await assert.rejects(roleCommand(command), { code: 'PK104' });
            assert.equal((await scopedRuntime()).length, 1);
            await admin`UPDATE "user" SET role = 'user' WHERE id = ${ids.member}`;
            await assert.rejects(activate(), { code: 'PK102' });
            await admin`UPDATE "user" SET role = 'member', branch_id = NULL WHERE id = ${ids.member}`;
            await admin`UPDATE user_roles SET role = 'promoter' WHERE id = 'k1-fixture-extra-admin'`;
            await assert.rejects(activate(), { code: 'PK102' });
            await admin`UPDATE user_roles SET role = 'tenant_admin' WHERE id = 'k1-fixture-extra-admin'`;
            await activate();

            const before = async () =>
              (
                await admin<{ audit: number; receipts: number }[]>`
              SELECT (SELECT count(*)::int FROM audit_log WHERE tenant_id = ${ids.pilot}) AS audit,
                (SELECT count(*)::int FROM pilot_role_receipts) AS receipts,
                (SELECT jsonb_agg(jsonb_build_array(id, role, branch_id) ORDER BY id)
                  FROM "user" WHERE tenant_id = ${ids.pilot}) AS primary_roles,
                (SELECT jsonb_agg(jsonb_build_array(id, role, branch_id) ORDER BY id)
                  FROM user_roles WHERE tenant_id = ${ids.pilot}) AS grants
            `
              )[0];
            const initial = await before();
            await assert.rejects(scopedRuntime(), closed);
            await assert.rejects(scopedRuntime('grant'), closed);
            await assert.rejects(
              admin`UPDATE "user" SET role = 'staff' WHERE id = ${ids.member}`,
              closed
            );
            await assert.rejects(admin`DELETE FROM "user" WHERE id = ${ids.clerk}`, closed);
            await assert.rejects(
              admin`DELETE FROM user_roles WHERE id = 'k1-fixture-extra-admin'`,
              closed
            );
            await assert.rejects(
              admin`
              INSERT INTO "user" (id, tenant_id, role, name, email, "emailVerified", "createdAt", "updatedAt")
              VALUES ('k1-better-auth', ${ids.pilot}, 'member', 'Synthetic', 'k1-auth@example.invalid', false, now(), now())
            `,
              closed
            );
            await assert.rejects(
              admin`
              INSERT INTO user_roles (id, tenant_id, user_id, role)
              VALUES ('k1-mismatched-grant', ${ids.other}, ${ids.member}, 'member')
            `,
              closed
            );
            await assert.rejects(
              admin`UPDATE branches SET is_active = false WHERE id = ${ids.branch}`,
              closed
            );
            await assert.rejects(roleCommand(runtime), { code: '42501' });
            await assert.rejects(command`SELECT token FROM "session"`, { code: '42501' });
            await assert.rejects(command`SELECT * FROM pilot_role_receipts`, { code: '42501' });

            await withK1Login(admin, url, 'anonymous', anonymous =>
              assert.rejects(roleCommand(anonymous), { code: '42501' })
            );
            for (const request of [
              { actor: null },
              { session: null },
              { target: ids.admin },
              { session: ids.clerkSession },
              { actor: ids.clerk, session: ids.clerkSession },
              { target: ids.foreign },
              { branch: ids.foreignBranch },
              { tenant: ids.other },
              { role: 'promoter' },
              { role: 'staff', branch: null },
              { role: 'tenant_admin', branch: null },
              { role: 'tenant_admin', branch: null, operation: 'revoke', target: ids.clerk },
              { role: 'branch_manager' },
              { role: 'branch_manager', operation: 'revoke', target: ids.protected },
            ] satisfies RoleRequest[]) {
              await assert.rejects(
                roleCommand(command, request),
                request.tenant ? { code: 'PK104' } : refuse
              );
            }
            assert.deepEqual(await before(), initial);
            await admin`UPDATE "session" SET "expiresAt" = now() - interval '1 second' WHERE id = ${ids.adminSession2}`;
            await assert.rejects(
              roleCommand(command, { actor: ids.admin2, session: ids.adminSession2 }),
              refuse
            );
            await admin`UPDATE "session" SET "expiresAt" = now() + interval '1 hour' WHERE id = ${ids.adminSession2}`;
            const unknown = randomUUID();
            assert.equal(
              await command.begin('read only', tx => roleCommand(tx, { key: unknown }, true)),
              null
            );

            const runtimePrimary = () =>
              runtime.begin(async tx => {
                await tx`SELECT set_config('app.current_tenant_id', ${ids.pilot}, true),
                  set_config('app.current_access_tenant_id', ${ids.pilot}, true),
                  set_config('app.current_actor_id', ${ids.member}, true)`;
                const [primary] = await tx`SELECT role, branch_id FROM "user"
                  WHERE (tenant_id, id) = (${ids.pilot}, ${ids.member})`;
                return primary;
              });
            const memberPrimary = await runtimePrimary();
            assert.deepEqual(memberPrimary, { role: 'member', branch_id: null });

            const request = { role: 'staff', key: randomUUID() } as const;
            assert.equal(await roleCommand(command, request), true);
            assert.deepEqual(await runtimePrimary(), { role: 'staff', branch_id: ids.branch });
            assert.equal(
              (await admin`SELECT id FROM "session" WHERE id = ${ids.memberSession}`).length,
              0
            );
            const granted = await before();
            assert.equal(granted.audit, initial.audit + 1);
            assert.equal(granted.receipts, initial.receipts + 1);
            const freshSession = await seedK1Session(admin, ids.member);
            assert.equal(await roleCommand(command, request), true);
            assert.deepEqual(await before(), granted);
            assert.equal(await roleCommand(command, { ...request, key: randomUUID() }), true);
            assert.deepEqual(await before(), { ...granted, receipts: granted.receipts + 1 });
            assert.equal(
              await command.begin('read only', tx => roleCommand(tx, request, true)),
              true
            );
            await assert.rejects(roleCommand(command, { ...request, role: 'agent' }), {
              code: 'PK105',
            });

            const rollback = new Error('K1 rollback fixture');
            const made = await before();
            await assert.rejects(
              command.begin(async tx => {
                await roleCommand(tx, { role: 'agent' });
                throw rollback;
              }),
              rollback
            );
            assert.deepEqual(await before(), made);
            assert.equal(
              (await admin`SELECT id FROM "session" WHERE id = ${freshSession}`).length,
              1
            );
            assert.equal(await roleCommand(command, { operation: 'revoke', role: 'staff' }), true);
            assert.deepEqual(await runtimePrimary(), memberPrimary);
            assert.equal(
              (await admin`SELECT id FROM "session" WHERE id = ${freshSession}`).length,
              0
            );

            const agent = { role: 'agent' } as const;
            const staff = { actor: ids.admin2, session: ids.adminSession2, role: 'staff' } as const;
            const memberGrants = () => admin`SELECT id, role, branch_id
              FROM user_roles WHERE user_id = ${ids.member} ORDER BY role`;
            for (const [first, second] of [
              [agent, staff],
              [staff, agent],
            ]) {
              assert.equal(
                await inLockOrder(
                  admin,
                  command,
                  tx => roleCommand(tx, first),
                  () => roleCommand(command, second)
                ),
                true
              );
              const grants = await memberGrants();
              assert.deepEqual(
                grants.map(({ role }) => role),
                ['agent', 'member', 'staff']
              );
              assert.deepEqual(await runtimePrimary(), {
                role: second.role,
                branch_id: ids.branch,
              });
              assert.equal(await roleCommand(command, first), true);
              assert.deepEqual(await runtimePrimary(), { role: first.role, branch_id: ids.branch });
              assert.deepEqual([...(await memberGrants())], [...grants]);
              await roleCommand(command, { ...agent, operation: 'revoke' });
              await roleCommand(command, { ...staff, operation: 'revoke' });
            }
            await proveK1SixthRoleOrders(admin, command, url, before);
            assert.equal(
              await inLockOrder(
                admin,
                command,
                tx => roleCommand(tx, agent),
                () => roleCommand(command, { ...agent, operation: 'revoke' })
              ),
              true
            );
            assert.deepEqual(
              (await memberGrants()).map(({ role, branch_id }) => ({ role, branch_id })),
              [{ role: 'member', branch_id: null }]
            );
            await roleCommand(command, agent);
            assert.equal(
              await inLockOrder(
                admin,
                command,
                tx => roleCommand(tx, { ...agent, operation: 'revoke' }),
                () => roleCommand(command, agent)
              ),
              true
            );
            await roleCommand(command, { ...agent, operation: 'revoke' });

            await proveK1Approvals(admin, command, approver, roster);

            await admin`SELECT public.interdomestik_apply_runtime_grants(${runtimeRole}::name)`;
            await assert.rejects(scopedRuntime(), closed);
            await assert.rejects(scopedRuntime('grant'), closed);
            await assert.rejects(roleCommand(runtime), { code: '42501' });
            assert.equal(
              (
                await admin`UPDATE "user" SET role = 'promoter' WHERE id = ${ids.foreign} RETURNING id`
              ).length,
              1
            );
            assert.equal(
              (
                await admin`UPDATE "user" SET name = 'Updated profile' WHERE id = ${ids.member} RETURNING id`
              ).length,
              1
            );
          })
        )
      )
    );
  });
});
