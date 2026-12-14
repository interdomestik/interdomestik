import { injectClients, observedPair, resetClients } from './pool-proof.fixture';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

import type postgres from 'postgres';

import { mintTenantAuthority } from '../src/tenant-authority';
import { homeTenant } from './claim-correspondence.fixture';

export const ownBranch = 'wp12-branch-one';
export const foreignBranch = 'wp12-branch-two';

/** A session and its matching authority, as the register admission requires them. */
export function actor(
  id: string,
  role: string,
  accessTenantId = homeTenant,
  branchId: string | null = ownBranch
) {
  return {
    session: { user: { id, role, tenantId: homeTenant, branchId, accessTenantId } },
    authority: mintTenantAuthority({
      purpose: 'session',
      tenantId: homeTenant,
      accessTenantId,
      principal: { userId: id, role, branchId, agentId: null },
    }),
  };
}

export type Actor = ReturnType<typeof actor>;

/** Resolves the domain package's own export without importing application files. */
export function importDomain<T>(
  name: string,
  packageName: 'domain-claims' | 'domain-documents' = 'domain-claims'
): Promise<T> {
  const workspace = createRequire(new URL(`../../${packageName}/package.json`, import.meta.url));
  return import(pathToFileURL(workspace.resolve(`@interdomestik/${packageName}${name}`)).href);
}

/**
 * Supplies the scratch database's guarded pools to the real package entry points for `run`:
 * the domain's tenant transactions then run on the restricted runtime connection.
 */
export async function withDomainPools<T>(
  admin: postgres.Sql,
  runtime: postgres.Sql,
  run: () => Promise<T>
) {
  const previousRole = process.env.DB_RLS_ROLE;
  const [{ name }] = await admin<{ name: string }[]>`select current_database() as name`;
  const [{ login }] = await runtime<{ login: string }[]>`select session_user as login`;
  injectClients(admin, runtime, login, name);
  delete process.env.DB_RLS_ROLE;
  try {
    // Publish the guarded pair and finish the capacity probe before the first
    // lock race or transaction counter starts.
    await import('../src/db');
    await observedPair();
    return await run();
  } finally {
    try {
      await resetClients();
    } finally {
      if (previousRole === undefined) delete process.env.DB_RLS_ROLE;
      else process.env.DB_RLS_ROLE = previousRole;
    }
  }
}

/** Polls until connection `pending` waits on a lock held by connection `holder`. */
export async function waitUntilBlocked(
  admin: postgres.Sql,
  pending: () => Promise<number>,
  holder: number
) {
  const until = Date.now() + 4_000;
  // Polls every 20 ms until the pending connection waits on the holder (recursive, not a loop).
  const poll = async (): Promise<number> => {
    if (Date.now() >= until) {
      throw new Error(`Expected a connection to block on connection ${holder}`);
    }
    const pid = await pending();
    if (pid) {
      const [{ blocked }] = await admin<{ blocked: boolean }[]>`
        select ${holder} = any(pg_blocking_pids(${pid})) as blocked`;
      if (blocked) return pid;
    }
    await new Promise(resolve => setTimeout(resolve, 20));
    return poll();
  };
  return poll();
}

/** Select the actual waiter, never an idle backend left over from a pool probe. */
export async function runtimePid(admin: postgres.Sql, holder: number) {
  const [row] = await admin<{ pid: number }[]>`
    select pid from pg_stat_activity
    where application_name = 'wp12_register_runtime' and datname = current_database()
      and ${holder}::int = any(pg_blocking_pids(pid))`;
  return row?.pid ?? 0;
}
