import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { require as load } from 'tsx/cjs/api';
import {
  disposableDatabases,
  localDocker,
  projectEnvironment,
  prototypeEnvironment,
} from './parallel-verify-isolation.mjs';
import { DATABASE_ENV_KEYS, HOST_ENV_KEYS } from './verify-machine-env.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));

test('no ambient DB, external URL, port, or state override leaks to either worker', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'verify-env-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = prototypeEnvironment(dir, {
    DATABASE_URL: 'remote',
    E2E_SERVER_DATABASE_URL_RLS: 'remote',
    PGHOST: 'remote',
    PW_PORT: '3000',
    PILOT_HOST: 'override',
    PW_EXTERNAL_SERVER: '1',
    PW_REUSE_SERVER: '1',
    PLAYWRIGHT_JSON_OUTPUT_FILE: 'shared',
    LOGIN_HANDOFF_FIXTURE_DATABASE_URL: 'shared',
    CI: 'true',
    BETTER_AUTH_SECRET: 'ignored',
  });
  assert.deepEqual(base, {});
  const ks = projectEnvironment(base, 'ks');
  const mk = projectEnvironment(base, 'mk');
  for (const [env, db, app] of [
    [ks, '55438', '3310'],
    [mk, '5432', '3311'],
  ]) {
    assert.equal(env.PORT, app);
    assert.equal(env.PW_PORT, app);
    assert.equal(env.PLAYWRIGHT_BASE_URL, 'http://127.0.0.1:' + app);
    for (const key of HOST_ENV_KEYS) assert.ok(env[key].endsWith('127.0.0.1.nip.io:' + app));
    for (const key of DATABASE_ENV_KEYS) {
      const target = new URL(env[key]);
      assert.equal(target.hostname, '127.0.0.1');
      assert.equal(target.port, db);
      assert.equal(target.pathname, '/interdomestik_test');
    }
    assert.equal(env.INTERDOMESTIK_TASK_OWNS_PORT, '0');
  }
  assert.equal(
    new Set([ks.PORT, mk.PORT, new URL(ks.DATABASE_URL).port, new URL(mk.DATABASE_URL).port]).size,
    4
  );
  writeFileSync(path.join(dir, '.env.local'), '');
  assert.throws(() => prototypeEnvironment(dir, {}), /without local env/u);
});

test('the non-CI MK expiry fixture only uses the prepared parallel gate mapping', () => {
  const { selectExpiryFixture } = load(
    '../../apps/web/e2e/gate/test/login-handoff-isolated-expiry.ts',
    import.meta.url
  );
  const env = { ...projectEnvironment({}, 'mk'), PW_FAST_GATES: '1', VERIFY_PARALLEL: '1' };
  const url = env.DATABASE_URL;
  assert.deepEqual(selectExpiryFixture(env), { url, bootstrap: false });
  assert.throws(
    () => selectExpiryFixture({ ...env, LOGIN_HANDOFF_FIXTURE_DATABASE_URL: url }),
    /rejected/u
  );
  for (const key of [
    'VERIFY_PARALLEL',
    'PW_PARALLEL_BUILD',
    'PW_FAST_GATES',
    'PW_PORT',
    'PORT',
    'PLAYWRIGHT_BASE_URL',
    ...DATABASE_ENV_KEYS,
  ]) {
    assert.throws(() => selectExpiryFixture({ ...env, [key]: undefined }), /rejected/u);
  }
  for (const other of [
    url.replace('127.0.0.1', 'ci-postgres'),
    url.replace('5432', '54322'),
    url.replace('interdomestik_test', 'postgres'),
    url + '?options=override',
  ]) {
    const changed = Object.fromEntries(DATABASE_ENV_KEYS.map(key => [key, other]));
    assert.throws(() => selectExpiryFixture({ ...env, ...changed }), /rejected/u);
  }
  assert.throws(() => selectExpiryFixture({ DATABASE_URL: url }), /rejected/u);
  assert.deepEqual(selectExpiryFixture({ CI: 'true', DATABASE_URL: url }), {
    url,
    bootstrap: false,
  });
  assert.deepEqual(selectExpiryFixture({ LOGIN_HANDOFF_FIXTURE_DATABASE_URL: url }), {
    url,
    bootstrap: true,
  });
});

test('docker refuses remote contexts and pins a local socket', () => {
  const commands = [];
  const mock = endpoint => (_, args) => {
    commands.push(args);
    if (args[1] === 'show') return 'context';
    return JSON.stringify(endpoint);
  };
  assert.throws(() => localDocker(root, mock('tcp://remote')), /Local Docker/u);
  localDocker(root, mock('unix:///local/socket'))(['version']);
  assert.deepEqual(commands.at(-1), ['--host', 'unix:///local/socket', 'version']);
});

test('an occupied port or mismatched publication never causes reuse or removal of another database', async () => {
  for (const failure of ['busy', 'shared', 'wrong-port', 'any-host', null]) {
    const removed = [];
    const ids = ['a'.repeat(64), 'b'.repeat(64)];
    const bindings = new Map();
    const db = disposableDatabases(root, args => {
      if (args[0] === 'run') {
        if (failure === 'busy' && bindings.size) throw new Error('busy');
        const id = ids[bindings.size];
        assert.ok(args.includes('--pull=never'));
        const address = args[args.indexOf('--publish') + 1];
        assert.equal(address, bindings.size ? '127.0.0.1:5432:5432' : '127.0.0.1:55438:5432');
        bindings.set(id, { image: args.at(-1), port: address.split(':')[1] });
        return failure === 'shared' ? ids[0] : id;
      }
      if (args[0] === 'inspect') {
        const { image, port } = bindings.get(args.at(-1));
        const binding = {
          HostIp: failure === 'any-host' ? '0.0.0.0' : '127.0.0.1',
          HostPort: failure === 'wrong-port' ? '54322' : port,
        };
        return image + '|true|' + JSON.stringify({ '5432/tcp': [binding] });
      }
      if (args[0] === 'rm') removed.push(args.at(-1));
      else assert.equal(args[0], 'exec');
      return '';
    });
    const start = async () => {
      await db.start('ks');
      await db.start('mk');
    };
    if (failure) await assert.rejects(start());
    else await start();
    assert.ok(db.dispose());
    assert.ok(db.dispose());
    assert.deepEqual(removed, failure ? [ids[0]] : ids);
  }
});
