import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  withDisposableClient,
  type DisposableClient,
} from '../../../../packages/database/src/disposable-client';
import { IMPORT_TABLES } from './wp18-harness-login';
import { RUNTIME_LOGIN } from './wp18-runtime-target';

// Proof side of the managed WP-18 harness: the runtime login, forced RLS, the launches that must be
// refused, and the absence of the setup credential from everything the app and the runner leave.

const WEB = path.resolve(__dirname, '../..');
const SERVER = path.join(__dirname, 'wp18-managed-server.mjs');

/** The app's tenant login: restricted, and refused on the identity tables. */
export function attestRuntime(runtimeUrl: string) {
  return withDisposableClient(
    runtimeUrl,
    { applicationName: 'wp18_managed_runtime_probe' },
    async login => {
      const [who] = await login`select session_user::text as session, current_user::text as role`;
      assert.deepEqual({ ...who }, { session: RUNTIME_LOGIN, role: RUNTIME_LOGIN });
      await assert.rejects(login`select id from public.session limit 1`, { code: '42501' });
      await assert.rejects(login`select id from public.tenants limit 1`, { code: '42501' });
      return { login: RUNTIME_LOGIN, identityTables: '42501' };
    }
  );
}

export async function forcedPolicies(admin: DisposableClient) {
  const rows = await admin<{ table: string; forced: boolean; deletes: boolean }[]>`
    select c.relname as table, c.relrowsecurity and c.relforcerowsecurity as forced,
      has_table_privilege(${RUNTIME_LOGIN}, c.oid, 'DELETE') as deletes
    from pg_class c where c.relnamespace = 'public'::regnamespace
      and c.relname = any(${IMPORT_TABLES}) order by 1`;
  assert.equal(rows.length, IMPORT_TABLES.length);
  assert.ok(rows.every(row => row.forced && !row.deletes));
  return rows.map(row => row.table);
}

/** The real child environment and arguments, as the operating system reports them. */
export function childProcessText(pid: string) {
  const id = Number(pid);
  assert.ok(Number.isSafeInteger(id) && id > 0 && String(id) === pid, 'invalid process identifier');
  if (process.platform === 'linux')
    return ['environ', 'cmdline']
      .map(name => readFileSync(`/proc/${id}/${name}`, 'utf8'))
      .join('\0');
  return execFileSync('/bin/ps', ['eww', '-o', 'command=', '-p', String(id)], { encoding: 'utf8' });
}

/** Every spelling of a database credential that must stay in the harness. */
export function credentialForms(url: string): string[] {
  const { username, password } = new URL(url);
  assert.ok(username && password, 'the setup URL needs a password, or its absence proves nothing');
  const decoded = `${decodeURIComponent(username)}:${decodeURIComponent(password)}@`;
  // JSON escapes a quotation mark or a backslash of the decoded password.
  return [url, `${username}:${password}@`, decoded, JSON.stringify(decoded).slice(1, -1)];
}

/**
 * Fails with the name of the place and the number of the secret, never with its value. The search is
 * on UTF-8 bytes, so no decoding of the place can hide a secret outside ASCII.
 */
export function assertAbsent(place: string, content: string | Buffer, secrets: readonly string[]) {
  assert.ok(
    secrets.length > 0 && secrets.every(secret => secret.length > 7),
    'no secret to look for'
  );
  const bytes = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
  secrets.forEach((secret, index) =>
    assert.ok(
      !bytes.includes(secret, 0, 'utf8'),
      `secret ${index + 1} of ${secrets.length} reached ${place}`
    )
  );
}

/** Checks every file the run left. A trace archive cannot be searched as text, so none may exist. */
export function assertResultsClean(directory: string, secrets: readonly string[]) {
  const files = readdirSync(directory, { recursive: true, withFileTypes: true }).filter(entry =>
    entry.isFile()
  );
  assert.ok(files.length > 0, 'the managed run left no result to check');
  for (const { name, parentPath } of files) {
    assert.ok(!/\.(?:zip|webm)$/u.test(name), `the managed run recorded ${name}`);
    assertAbsent(name, readFileSync(path.join(parentPath, name)), secrets);
  }
  return files.length;
}

export function refusedLaunches(env: NodeJS.ProcessEnv, setupUrl: string, pidFile: string) {
  const { DATABASE_URL: identity, DATABASE_URL_RLS: runtime } = env;
  const elsewhere = new URL(identity ?? '');
  elsewhere.pathname = '/postgres';
  const cases = [
    ['a missing runtime login', { DATABASE_URL_RLS: undefined }],
    ['a missing identity login', { DATABASE_URL: undefined }],
    ['swapped logins', { DATABASE_URL: runtime, DATABASE_URL_RLS: identity }],
    ['the identity login in both slots', { DATABASE_URL_RLS: identity }],
    ['the runtime login in both slots', { DATABASE_URL: runtime }],
    ['the setup login for identity', { DATABASE_URL: setupUrl }],
    ['the setup login for the runtime', { DATABASE_URL_RLS: setupUrl }],
    ['another database', { DATABASE_URL: elsewhere.toString() }],
    ['a retained harness URL', { E2E_DATABASE_URL: setupUrl }],
  ] as const;
  for (const [name, patch] of cases) {
    const run = spawnSync(process.execPath, [SERVER], {
      cwd: WEB,
      env: { ...env, ...patch, WP18_MANAGED_PID_FILE: pidFile },
      encoding: 'utf8',
      timeout: 30_000,
    });
    assert.equal(run.status, 1, name);
    assert.match(run.stderr, /\[wp18-managed-server\] refused: /u, name);
    assert.ok(!existsSync(pidFile), `${name} started the app`);
    assertAbsent(name, run.stderr + run.stdout, credentialForms(setupUrl));
  }
  return cases.length;
}
