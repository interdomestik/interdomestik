import assert from 'node:assert/strict';
import { createHash, X509Certificate } from 'node:crypto';
import { registerHooks } from 'node:module';
import { Socket } from 'node:net';
import test from 'node:test';
import { RELEASE_PROOF_POSTGRES_VERSION } from '../src/release-postgres-version';
import { TEST_CA_PEM } from './seed-tls-ca.fixture';

type Preflight = typeof import('../src/admin-connection-preflight').withPreflightedAdminConnection;
type Endpoint = 'local_scratch' | 'supabase_direct';

const driverModule = 'release-version-test:driver';
const child = globalThis as typeof globalThis & {
  releaseVersionTestDriver?: (options: unknown) => unknown;
};
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const database = 'interdomestik_admin_config_release_version';
const scratchHost = '127.0.0.1:1';
const hostedHost = 'db.abc123def456ghi789jk.supabase.co:5432';
const scratchUrl = `postgres://fixture:fixture@${scratchHost}/${database}`;
const certificate = new X509Certificate(TEST_CA_PEM);
const now = (Date.parse(certificate.validFrom) + Date.parse(certificate.validTo)) / 2;

async function checkPreflight(
  entry: Preflight,
  environmentClass: Endpoint,
  version: number,
  admitted: boolean
) {
  const hosted = environmentClass === 'supabase_direct';
  const endpoint = hosted ? hostedHost : scratchHost;
  const env = hosted
    ? {
        DATABASE_URL: `postgres://fixture:fixture@${endpoint}/${database}`,
        DATABASE_ADMIN_CA_PEM_BASE64: Buffer.from(TEST_CA_PEM).toString('base64'),
      }
    : { DATABASE_URL: scratchUrl, NODE_ENV: 'test', ADMIN_DB_LOCAL_SCRATCH: '1' };
  const receipt = {
    environmentClass,
    endpointSha256: hash(endpoint),
    caSha256: hash(hosted ? TEST_CA_PEM : ''),
    expectedRolsuper: false,
    expectedRolbypassrls: false,
  };
  const authority = { ...receipt, receiptSha256: hash(JSON.stringify(receipt)) };
  const calls: string[] = [];
  const reserved = Object.assign(
    async (parts: TemplateStringsArray, ...values: unknown[]) => {
      calls.push('probe');
      assert.match(parts[0], /SELECT pg_backend_pid\(\)::int AS pid/u);
      assert.deepEqual(values, [
        'fixture',
        database,
        'interdomestik_admin_config_v1',
        false,
        false,
      ]);
      return [
        {
          pid: 42,
          identity_ok: true,
          owner_ok: true,
          role_ok: true,
          state_ok: true,
          tls: hosted,
          server_version_num: version,
        },
      ];
    },
    { release: () => calls.push('release') }
  );
  child.releaseVersionTestDriver = () => ({
    reserve: async () => {
      calls.push('reserve');
      return reserved;
    },
    end: async () => {
      calls.push('end');
    },
  });
  const result = await entry(env, now, new AbortController().signal, authority, async sql => {
    assert.equal(sql, reserved);
    calls.push('operation');
  });
  if (admitted) {
    assert.ok(result.ok);
    assert.equal(result.summary.endpoint_class, environmentClass);
    assert.equal(result.summary.server_major, 17);
    assert.deepEqual(calls, ['reserve', 'probe', 'operation', 'probe', 'release', 'end']);
  } else {
    assert.deepEqual(result, {
      ok: false,
      error: { code: 'ADMIN_DB_PREFLIGHT_VERSION_REJECTED' },
    });
    assert.deepEqual(calls, ['reserve', 'probe', 'release', 'end']);
  }
}

test('release version gates refuse before any operation or scratch creation', async t => {
  const previousEnv = process.env;
  process.env = { NODE_ENV: 'test' };
  const network = t.mock.method(Socket.prototype, 'connect', () => {
    assert.fail('Unexpected socket');
  });
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'postgres') return { url: driverModule, shortCircuit: true };
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url !== driverModule) return nextLoad(url, context);
      return {
        format: 'commonjs',
        shortCircuit: true,
        source: 'module.exports = options => globalThis.releaseVersionTestDriver(options);',
      };
    },
  });
  t.after(() => {
    hooks.deregister();
    delete child.releaseVersionTestDriver;
    process.env = previousEnv;
  });
  const { withPreflightedAdminConnection, withPreflightedPg17AdminConnection } =
    await import('../src/admin-connection-preflight');
  const { withScratchDatabase } = await import('./pg16/scratch-database');

  await t.test('ordinary hosted preflight admits PG17.x and refuses other majors', async () => {
    await checkPreflight(withPreflightedAdminConnection, 'supabase_direct', 170006, true);
    for (const version of [150018, 160016, 180000])
      await checkPreflight(withPreflightedAdminConnection, 'supabase_direct', version, false);
  });
  await t.test('ordinary scratch and dedicated staging preflight require 17.12', async () => {
    for (const [entry, endpoint] of [
      [withPreflightedAdminConnection, 'local_scratch'],
      [withPreflightedPg17AdminConnection, 'local_scratch'],
      [withPreflightedPg17AdminConnection, 'supabase_direct'],
    ] as const) {
      await checkPreflight(entry, endpoint, RELEASE_PROOF_POSTGRES_VERSION, true);
      for (const version of [170011, 170013]) await checkPreflight(entry, endpoint, version, false);
    }
  });
  await t.test(
    'scratch creation defaults to 17.12 without the optional preflight',
    async scenario => {
      for (const version of [160016, 170011, 170013]) {
        const query = scenario.mock.fn(async (parts: TemplateStringsArray) => {
          assert.equal(parts.join('?'), 'SHOW server_version_num');
          return [{ server_version_num: String(version) }];
        });
        const unsafe = scenario.mock.fn(async () => assert.fail('Unexpected scratch SQL'));
        const end = scenario.mock.fn(async () => {});
        const construct = scenario.mock.fn(() => Object.assign(query, { unsafe, end }));
        const work = scenario.mock.fn(async () => assert.fail('Unexpected scratch work'));
        child.releaseVersionTestDriver = construct;
        await assert.rejects(
          withScratchDatabase('version_refusal', work, { adminUrl: scratchUrl }),
          {
            message: 'Scratch test requires PostgreSQL 17.12',
          }
        );
        assert.equal(construct.mock.callCount(), 1);
        assert.equal(query.mock.callCount(), 1);
        assert.equal(unsafe.mock.callCount(), 0);
        assert.equal(work.mock.callCount(), 0);
        assert.equal(end.mock.callCount(), 1);
      }
    }
  );
  assert.equal(network.mock.callCount(), 0);
});
