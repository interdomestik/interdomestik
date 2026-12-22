import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  withDisposableClient,
  type DisposableClient,
} from '../../../../packages/database/src/disposable-client';
import { RUNTIME_LOGIN } from './wp18-runtime-target';

// Proof side of the managed WP-18 harness: the app's login, forced RLS, the real child process and
// the launches that must be refused.

const WEB = path.resolve(__dirname, '../..');
const SERVER = path.join(__dirname, 'wp18-managed-server.mjs');

/** The login the app uses for everything: restricted, and refused on the identity tables. */
export async function attestRuntime(runtimeUrl: string) {
  return withDisposableClient(
    runtimeUrl,
    { applicationName: 'wp18_managed_runtime_probe' },
    async login => {
      const [users] = await login`select session_user::text as "sessionUser",
        current_user::text as "currentUser"`;
      assert.deepEqual({ ...users }, { sessionUser: RUNTIME_LOGIN, currentUser: RUNTIME_LOGIN });
      await assert.rejects(login`select id from public.session limit 1`, { code: '42501' });
      await assert.rejects(login`select id from public.tenants limit 1`, { code: '42501' });
      return { ...users, identityReads: '42501' };
    }
  );
}

export async function forcedPolicies(admin: DisposableClient) {
  const rows = await admin<{ table: string; forced: boolean; grants: string }[]>`
    select c.relname as table, c.relrowsecurity and c.relforcerowsecurity as forced,
      concat_ws(',', case when has_any_column_privilege(${RUNTIME_LOGIN}, c.oid, 'SELECT') then 'select' end,
        case when has_any_column_privilege(${RUNTIME_LOGIN}, c.oid, 'INSERT') then 'insert' end,
        case when has_any_column_privilege(${RUNTIME_LOGIN}, c.oid, 'UPDATE') then 'update' end,
        case when has_table_privilege(${RUNTIME_LOGIN}, c.oid, 'DELETE') then 'delete' end) as grants
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = any(${[
      'membership_import_assignments',
      'membership_import_lists',
      'membership_import_receipts',
      'membership_import_rows',
      'membership_prior_paid_list_revisions',
      'sponsor_contract_year_seats',
      'sponsor_contract_years',
    ]}) order by 1`;
  assert.equal(rows.length, 7);
  assert.ok(rows.every(row => row.forced && !row.grants.includes('delete')));
  return rows.map(row => ({ ...row }));
}

/** The real child environment and arguments, as the operating system reports them. */
export function childProcessText(pid: string) {
  if (process.platform === 'linux')
    return ['environ', 'cmdline']
      .map(name => readFileSync(`/proc/${pid}/${name}`, 'utf8'))
      .join('\0');
  return execFileSync('ps', ['eww', '-o', 'command=', '-p', pid], { encoding: 'utf8' });
}

export function refusedLaunches(env: NodeJS.ProcessEnv, setupUrl: string, pidFile: string) {
  const runtime = env.E2E_SERVER_DATABASE_URL_RLS;
  for (const [name, patch] of [
    ['a missing runtime URL', { E2E_SERVER_DATABASE_URL_RLS: undefined }],
    ['a setup URL in the runtime slot', { E2E_SERVER_DATABASE_URL_RLS: setupUrl }],
    ['a setup URL in the admin slot', { DATABASE_URL: setupUrl }],
    ['a retained harness URL', { E2E_DATABASE_URL: setupUrl }],
  ] as const) {
    const run = spawnSync(process.execPath, [SERVER], {
      cwd: WEB,
      env: { ...env, ...patch, WP18_MANAGED_PID_FILE: pidFile },
      encoding: 'utf8',
      timeout: 30_000,
    });
    assert.notEqual(run.status, 0, name);
    assert.ok(!existsSync(pidFile), `${name} started the app`);
    assert.ok(![runtime, setupUrl].some(url => url && run.stderr.includes(url)), name);
  }
}
