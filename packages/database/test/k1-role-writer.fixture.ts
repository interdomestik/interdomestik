import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { withDisposableClient } from '../src/disposable-client';
import { signal, waitForLockWaiters } from './exchange-rates-lock.fixture';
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
  run: (login: postgres.Sql, role: string) => Promise<T>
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
        return run(login, username);
      }
    );
  } finally {
    await admin.unsafe(`DROP OWNED BY ${role}`);
    await admin.unsafe(`DROP ROLE ${role}`);
  }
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
  for (const [id, tenant, role, branch] of users) {
    await admin`INSERT INTO "user" (id, tenant_id, branch_id, role, name, email, "emailVerified", "createdAt", "updatedAt")
      VALUES (${id}, ${tenant}, ${branch}, ${role}, 'Synthetic', ${id + '@example.invalid'}, true, now(), now())`;
  }
  for (const [session, actor] of [
    [ids.adminSession, ids.admin],
    [ids.adminSession2, ids.admin2],
    [ids.operatorSession, ids.operator],
    [ids.memberSession, ids.member],
    [ids.clerkSession, ids.clerk],
  ]) {
    await admin`INSERT INTO "session" (id, "userId", token, "expiresAt", "createdAt", "updatedAt")
      VALUES (${session}, ${actor}, ${randomUUID()}, now() + interval '1 hour', now(), now())`;
  }
}

export type RoleRequest = {
  tenant?: string;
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
    SELECT public.${db(command)}(${change.tenant ?? ids.pilot},
      ${change.actor === undefined ? ids.admin : change.actor},
      ${change.session === undefined ? ids.adminSession : change.session},
      ${change.key ?? randomUUID()}::uuid, ${change.target ?? ids.member},
      ${change.operation ?? 'grant'}, ${change.role ?? 'agent'}, ${change.branch === undefined ? ids.branch : change.branch},
      ${change.delegation ?? null}::uuid) AS applied
  `;
  return row.applied;
}

/** Commit the first writer only after the second reaches its PostgreSQL lock. */
export async function inLockOrder<T>(
  observer: postgres.Sql,
  first: postgres.Sql,
  setup: (tx: postgres.TransactionSql) => Promise<unknown>,
  contender: () => Promise<T>,
  beforeRelease?: () => Promise<unknown>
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
      pending.then(() => {
        throw new Error('K1 contender returned before the lock was released');
      }),
    ]);
    await beforeRelease?.();
    release.resolve();
    await holder;
    return await pending;
  } finally {
    release.resolve();
    await Promise.allSettled([holder, pending]);
  }
}
