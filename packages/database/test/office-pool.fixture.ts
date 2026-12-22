import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import type postgres from 'postgres';

import {
  officePostureProfile,
  officePostureSql,
  readOfficePosture,
  withOfficeRegistrationConnection,
  type OfficeCapability,
} from '../src/office-registration-connection';

import { withOfficeLogin } from './office-registration.fixture';
import {
  closeOfficeRegistrationPool,
  officeRegistrationClosed,
} from '../src/office-registration-command';
import { signal } from './exchange-rates-lock.fixture';

type Session = { pid: number; login: string; db: string; restricted: boolean };
type Run = (record: (session: Session) => Promise<number>) => Promise<number | undefined>;

// The release lane admits exactly 17.12. The separate PG16 entry asserts its own major instead.
const releaseServer = `current_setting('server_version_num') = '170012'`;
const pg16Server = `current_setting('server_version_num')::int / 10000 = 16`;
const posture = (
  server: string
) => `SELECT pg_backend_pid() AS pid, current_user AS login, current_database() AS db,
     current_user = session_user AND ${server}
     AND current_setting('row_security') = 'on' AND NOT rolsuper AND NOT rolbypassrls
     AND pg_has_role('interdomestik_office_call', 'USAGE') AS restricted
   FROM pg_catalog.pg_roles WHERE rolname = current_user`;

// Exercise the actual wrapper. A fixture client or a second backend cannot
// substitute for the one that owns the callback's transaction.
async function proveOne(url: URL, run: Run): Promise<number> {
  const entered = signal();
  let pid = 0;
  const release = signal();
  const observe = (row: Session) => {
    assert.equal(row.login, decodeURIComponent(url.username));
    assert.equal(row.db, decodeURIComponent(url.pathname.slice(1)));
    assert.equal(row.restricted, true);
    assert.ok(Number.isSafeInteger(row.pid) && row.pid > 0);
    return row.pid;
  };
  const held = run(async row => {
    pid = observe(row);
    entered.resolve();
    await release.promise;
    return row.pid;
  });
  await Promise.race([entered.promise, held]);
  assert.ok(pid, 'missing office transaction');
  const queued = run(row => Promise.resolve(observe(row)));
  try {
    assert.equal(await Promise.race([queued, wait(400, 'waiting')]), 'waiting');
  } finally {
    release.resolve();
  }
  assert.equal(await held, pid);
  assert.equal(await queued, pid);
  return pid;
}

async function proveClients(url: URL, server: string) {
  await proveOne(url, record =>
    withOfficeRegistrationConnection(true, async tx => {
      const [row] = await tx.unsafe<Session[]>(posture(server));
      return record(row);
    })
  );
}

/** The wrapper contention proof for a matrix cell: exact 17.12, or any PG16 server. */
export const proveOfficeClients = (url: URL, major: 16 | 17) =>
  proveClients(url, major === 16 ? pg16Server : releaseServer);

/** Names each real wrapper whose callback the configured login enters. The pool stays open. */
export async function enteredOfficeClients(): Promise<string[]> {
  const entered: string[] = [];
  await withOfficeRegistrationConnection(true, () => {
    entered.push('raw');
    return Promise.resolve();
  });
  return entered;
}

/** The driver's own posture check on the caller's transaction, for a login without a pool. */
export async function officePostureAllows(
  tx: postgres.TransactionSql,
  capability: OfficeCapability
) {
  await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
  const row = await readOfficePosture(
    (text, expected) => tx.unsafe(text, expected === undefined ? [] : [expected]),
    capability
  );
  return row?.allowed === true;
}

/** The driver's predicate against a manifest the caller altered; the wrappers never accept one. */
export async function officePostureMatches(tx: postgres.TransactionSql, profile: string) {
  await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
  const [row] = await tx.unsafe<{ allowed: boolean | null }[]>(officePostureSql, [profile]);
  return row?.allowed === true;
}

export { officePostureProfile, readOfficePosture, type OfficeCapability };

// Keep the conflicting-login refusal and plain-login SQL control on the very
// same wrapper exercised by the max-one contention check.
export async function proveOfficePools(
  admin: Parameters<typeof withOfficeLogin>[0],
  url: URL,
  attempt: () => Promise<unknown>,
  denied: { code: string }
) {
  try {
    await withOfficeLogin(
      admin,
      url,
      'call',
      async (_login, combinedUrl) => {
        process.env.OFFICE_REGISTRATION_DATABASE_URL = combinedUrl.href;
        assert.equal(await attempt(), officeRegistrationClosed);
        await closeOfficeRegistrationPool();
      },
      ['interdomestik_k1_role_call']
    );
    await withOfficeLogin(admin, url, 'call', async (_login, plainUrl) => {
      process.env.OFFICE_REGISTRATION_DATABASE_URL = plainUrl.href;
      await proveClients(plainUrl, releaseServer);
      await assert.rejects(attempt(), denied);
      await closeOfficeRegistrationPool();
    });
  } finally {
    delete process.env.OFFICE_REGISTRATION_DATABASE_URL;
    await closeOfficeRegistrationPool();
  }
}
