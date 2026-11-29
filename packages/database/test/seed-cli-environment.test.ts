import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { TEST_CA_PEM } from './seed-tls-ca.fixture';

const localUrl = 'postgres://fixture@127.0.0.1:1/seed_cli';
const remoteHost = 'seed-cli-writer.example.test';
const probe = `
  import assert from 'node:assert/strict';
  import { registerHooks } from 'node:module';
  import { Socket } from 'node:net';
  import { mock } from 'node:test';

  const hosted = process.argv[1] === 'hosted';
  let databaseImports = 0;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (/\\/db(?:\\.ts)?$/.test(specifier)) {
        databaseImports++;
        throw new Error('Probe stops at the database import');
      }
      return nextResolve(specifier, context);
    },
  });
  const network = mock.method(Socket.prototype, 'connect', () => assert.fail('Unexpected socket'));
  const logs = [];
  const errors = [];
  mock.method(console, 'log', (...args) => logs.push(args.join(' ')));
  const load = async path => { const m = await import(path); return m.default ?? m; };
  const { runSeedCli } = await load('./src/seed.ts');
  const { assertDisposableTarget, assertSeedTargetAllowed } = await load('./src/seed-target-guard.ts');
  const { runGoldenFirstBuild, seedGoldenModules } = await load('./src/seed-golden/index.ts');
  const cleanup = mock.method(seedGoldenModules, 'cleanup', () => assert.fail('Unexpected cleanup'));
  const injectedCheck = mock.fn(() => assert.fail('CLI must use its real target classifier'));
  const supplied = hosted ? { DATABASE_URL: ${JSON.stringify(localUrl)} } : process.env;

  assert.equal(assertDisposableTarget(supplied), 'local');
  assert.equal(assertSeedTargetAllowed(process.env), hosted ? 'confirmed-non-local' : 'local');
  let exitStatus;
  await runSeedCli(['e2e'], supplied, {
    assertSeedTargetAllowed: injectedCheck,
    runGoldenFirstBuild,
    exitSeed: async status => { exitStatus = status; },
    console: { log: console.log, error: (...args) => errors.push(args.join(' ')) },
  });
  assert.equal(injectedCheck.mock.callCount(), 0);
  assert.equal(databaseImports, hosted ? 0 : 1);
  assert.equal(cleanup.mock.callCount(), 0);
  assert.equal(network.mock.callCount(), 0);
  // For the admitted control, the import trap supplies the failure.
  assert.equal(exitStatus, 1);
  assert.deepEqual(errors, ['SEED_FAILED stage=run']);
  if (hosted) assert.deepEqual(logs, []);
`;

function runProbe(scenario: 'hosted' | 'local') {
  const directory = mkdtempSync(join(tmpdir(), 'seed-cli-environment-'));
  try {
    const ca = join(directory, 'ca.pem');
    // Allow the hosted TLS preflight to reach the import trap if disposable admission regresses.
    writeFileSync(ca, TEST_CA_PEM);
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '--eval', probe, scenario],
      {
        cwd: new URL('..', import.meta.url),
        env: {
          PATH: process.env.PATH,
          NODE_ENV: 'test',
          DATABASE_URL:
            scenario === 'hosted' ? `postgres://fixture@${remoteHost}:5432/seed_cli` : localUrl,
          SEED_TARGET_CONFIRM: `plan070:${remoteHost}`,
          SEED_TARGET_SSL_ROOT_CERT: ca,
          E2E_PASSWORD: ['x'.repeat(18), 'A', '1'].join(''),
          REQUIRE_RLS_INTEGRATION: '0',
        },
        encoding: 'utf8',
        timeout: 10_000,
      }
    );
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /seed-cli-writer\.example\.test/u);
  } finally {
    rmSync(directory, { recursive: true });
  }
}

test('E2E refuses a confirmed hosted writer despite a supplied disposable environment', () => {
  runProbe('hosted');
});

test('E2E admits a disposable environment shared by the caller and writer', () => {
  runProbe('local');
});
