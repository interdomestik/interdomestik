import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { withDisposableClient } from '../src/disposable-client';
import { signal, waitForLockWaiters } from './exchange-rates-lock.fixture';
import { runSequentially } from './in-order';
import { quoteIdentifier, quoteSqlLiteral } from './rls-test-connection';

export const ids = {
  pilot: 'k1-test-pilot',
  other: 'k1-test-other',
  branch: 'k1-test-branch',
  foreignBranch: 'k1-test-foreign-branch',
  admin: 'k1-test-admin',
  admin2: 'k1-test-admin-two',
  adminSession: 'k1-test-admin-session',
  adminSession2: 'k1-test-admin-session-two',
  operator: 'k1-test-operator',
  operatorSession: 'k1-test-operator-session',
  member: 'k1-test-member',
  memberSession: 'k1-test-member-session',
  protected: 'k1-test-protected',
  foreign: 'k1-test-foreign',
  clerk: 'k1-test-clerk',
  clerkSession: 'k1-test-clerk-session',
} as const;

export async function withK1Login<T>(
  admin: postgres.Sql,
  dbUrl: URL,
  capability: 'role_call' | 'roster_call' | 'approval' | 'runtime' | 'anonymous',
  run: (login: postgres.Sql, role: string, url: URL) => Promise<T>
): Promise<T> {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 15);
  const username =
    capability === 'runtime' ? `interdomestik_e2e_runtime_${suffix}` : `k1_proof_${suffix}`;
  const role = quoteIdentifier(username);
  const password = randomUUID();
  await admin.unsafe(
    `CREATE ROLE ${role} LOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS PASSWORD ${quoteSqlLiteral(password)}`
  );
  try {
    if (capability === 'runtime') {
      await admin`SELECT public.interdomestik_apply_runtime_grants(${username}::name)`;
    } else if (capability !== 'anonymous') {
      await admin.unsafe(
        `GRANT ${quoteIdentifier('interdomestik_k1_' + capability)} TO ${role} WITH INHERIT TRUE, SET FALSE`
      );
    }
    const url = new URL(dbUrl);
    url.username = username;
    url.password = password;
    return await withDisposableClient(
      url.href,
      { applicationName: 'k1_restricted_proof', max: 3 },
      async login => {
        const [identity] = await login`SELECT current_user = session_user AS genuine,
        NOT (rolsuper OR rolbypassrls) AS restricted FROM pg_roles WHERE rolname = current_user`;
        if (!identity?.genuine || !identity.restricted)
          throw new Error('Expected a restricted K1 login');
        return run(login, username, url);
      }
    );
  } finally {
    await admin.unsafe(`DROP OWNED BY ${role}`);
    await admin.unsafe(`DROP ROLE ${role}`);
  }
}

export async function seedK1Session(
  admin: postgres.Sql,
  actor: string,
  session: string = randomUUID()
) {
  await admin`INSERT INTO "session" (id, "userId", token, "expiresAt", "createdAt", "updatedAt")
    VALUES (${session}, ${actor}, ${randomUUID()}, now() + interval '1 hour', now(), now())`;
  return session;
}

export async function seedK1(admin: postgres.Sql) {
  await admin`INSERT INTO tenants (id, name, legal_name, country_code)
    VALUES (${ids.pilot}, 'K1 Pilot', 'K1 Pilot', 'MK'), (${ids.other}, 'K1 Other', 'K1 Other', 'KS')`;
  await admin`INSERT INTO branches (id, tenant_id, name, slug)
    VALUES (${ids.branch}, ${ids.pilot}, 'Pilot', 'k1-pilot'),
      (${ids.foreignBranch}, ${ids.other}, 'Other', 'k1-other')`;
  const users = [
    [ids.admin, ids.pilot, 'tenant_admin', null],
    [ids.admin2, ids.pilot, 'tenant_admin', null],
    [ids.operator, ids.other, 'super_admin', null],
    [ids.member, ids.pilot, 'member', null],
    [ids.clerk, ids.pilot, 'member', null],
    [ids.protected, ids.pilot, 'branch_manager', ids.branch],
    [ids.foreign, ids.other, 'user', null],
  ];
  await runSequentially(users, async ([id, tenant, role, branch]) => {
    await admin`INSERT INTO "user" (id, tenant_id, branch_id, role, name, email, "emailVerified", "createdAt", "updatedAt")
      VALUES (${id}, ${tenant}, ${branch}, ${role}, 'Synthetic', ${id + '@example.invalid'}, true, now(), now())`;
  });
  const sessions = [
    [ids.adminSession, ids.admin],
    [ids.adminSession2, ids.admin2],
    [ids.operatorSession, ids.operator],
    [ids.memberSession, ids.member],
    [ids.clerkSession, ids.clerk],
  ];
  await runSequentially(sessions, async ([session, actor]) => {
    await seedK1Session(admin, actor, session);
  });
}

export type RoleRequest = {
  tenant?: string | null;
  actor?: string | null;
  session?: string | null;
  target?: string;
  key?: string;
  operation?: 'grant' | 'revoke';
  role?: string;
  branch?: string | null;
  delegation?: string | null;
};

export async function roleCommand(
  db: postgres.Sql | postgres.TransactionSql,
  change: RoleRequest = {},
  receipt = false
) {
  const command = receipt ? 'k1_pilot_role_receipt' : 'k1_pilot_role_mutation';
  const [row] = await db<{ applied: boolean | null }[]>`
    SELECT public.${db(command)}(${change.tenant === undefined ? ids.pilot : change.tenant},
      ${change.actor === undefined ? ids.admin : change.actor},
      ${change.session === undefined ? ids.adminSession : change.session},
      ${change.key ?? randomUUID()}::uuid, ${change.target ?? ids.member},
      ${change.operation ?? 'grant'}, ${change.role ?? 'agent'}, ${change.branch === undefined ? ids.branch : change.branch},
      ${change.delegation ?? null}::uuid) AS applied
  `;
  return row.applied;
}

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

function contenderSettledEarly(): never {
  throw new Error('K1 contender settled before a PostgreSQL lock wait was observed');
}

/** Commit the first writer only after the second reaches its PostgreSQL lock. */
export async function inLockOrder<T>(
  observer: postgres.Sql,
  first: postgres.Sql,
  setup: (tx: postgres.TransactionSql) => Promise<unknown>,
  contender: () => Promise<T>,
  beforeRelease?: (blocker: number) => Promise<unknown>
) {
  const locked = signal();
  const release = signal();
  let pid = 0;
  const holder = first.begin(async tx => {
    [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    await setup(tx);
    locked.resolve();
    await release.promise;
  });
  let pending: Promise<T> | undefined;
  try {
    await Promise.race([locked.promise, holder]);
    pending = contender();
    await Promise.race([
      waitForLockWaiters(observer, pid, 1),
      pending.then(contenderSettledEarly, contenderSettledEarly),
    ]);
    await beforeRelease?.(pid);
    release.resolve();
    await holder;
    return await pending;
  } finally {
    release.resolve();
    await Promise.allSettled([holder, pending]);
  }
}

export async function proveK1SixthRoleOrders(
  admin: postgres.Sql,
  command: postgres.Sql,
  url: URL,
  before: () => Promise<{ audit: number; receipts: number }>
) {
  await runSequentially([false, true], async rejectFirst => {
    const allowed = { role: 'agent', key: randomUUID() };
    const sixth = {
      actor: ids.admin2,
      session: ids.adminSession2,
      role: 'promoter',
      branch: null,
      key: randomUUID(),
    };
    const beforeRace = await before();
    const run = async (request: typeof allowed | typeof sixth) => {
      if (request === sixth) return assert.rejects(roleCommand(command, sixth), { code: 'PK103' });
      assert.equal(await roleCommand(command, allowed), true);
    };
    let second: Promise<void> | undefined;
    try {
      await withDisposableClient(url.href, { applicationName: 'k1_race_holder' }, holder =>
        inLockOrder(
          admin,
          holder,
          tx => tx`SELECT id FROM "user" WHERE id = ${ids.member} FOR UPDATE`,
          () => run(rejectFirst ? sixth : allowed),
          async blocker => {
            second = run(rejectFirst ? allowed : sixth);
            const premature = () => assert.fail('Second K1 request failed to queue');
            await Promise.race([
              waitForLockWaiters(admin, blocker, 2),
              second.then(premature, premature),
            ]);
          }
        )
      );
      await second;
    } finally {
      await Promise.allSettled([second]);
    }
    const afterRace = await before();
    assert.equal(afterRace.receipts, beforeRace.receipts + 1);
    assert.equal(afterRace.audit, beforeRace.audit + 1);
    assert.deepEqual(
      [...(await admin`SELECT role, branch_id FROM "user" WHERE id = ${ids.member}`)],
      [{ role: 'agent', branch_id: ids.branch }]
    );
    assert.deepEqual(
      [...(await admin`SELECT role, branch_id FROM user_roles WHERE user_id = ${ids.member}`)],
      [{ role: 'agent', branch_id: ids.branch }]
    );
    assert.deepEqual(
      [
        ...(await admin`SELECT tenant_id, actor_id, operation_key FROM pilot_role_receipts
      WHERE operation_key IN (${allowed.key}, ${sixth.key})`),
      ],
      [{ tenant_id: ids.pilot, actor_id: ids.admin, operation_key: allowed.key }]
    );
    assert.deepEqual(
      [
        ...(await admin`SELECT actor_id, action, metadata->>'role' AS role FROM audit_log
      WHERE entity_id = ${ids.member}
        AND metadata->>'operationKey' IN (${allowed.key}, ${sixth.key})`),
      ],
      [{ actor_id: ids.admin, action: 'user.role_granted', role: 'agent' }]
    );
    await roleCommand(command, { ...allowed, operation: 'revoke', key: randomUUID() });
  });
}
