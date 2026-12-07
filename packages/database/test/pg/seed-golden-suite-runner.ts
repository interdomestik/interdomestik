import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { withDisposableClient } from '../../src/disposable-client';
import { goldenRoleFixture, proveGoldenCaptureRollback } from './seed-golden-role-fixture';
import {
  assertGoldenServiceActive,
  assertOwnedGoldenDatabase,
  withOwnedGoldenService,
} from './seed-golden-service';
import { withGoldenSuiteRoles } from './seed-golden-suite-lifecycle';

const files = [
  'test/pg/seed-golden-first-build-baseline.test.ts',
  'test/pg/seed-golden-first-build-admission.test.ts',
  'test/pg/seed-golden-first-build-sessions.test.ts',
  'test/pg/seed-golden-first-build-search-path.test.ts',
  'test/pg/seed-golden-first-build-transactions.test.ts',
];

function runTests(env: NodeJS.ProcessEnv = process.env) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', '--test', '--test-concurrency=1', ...files],
      {
        cwd: fileURLToPath(new URL('../../', import.meta.url)),
        stdio: 'inherit',
        env,
      }
    );
    const stopInt = () => {
      child.kill('SIGINT');
    };
    const stopTerm = () => {
      child.kill('SIGTERM');
    };
    process.on('SIGINT', stopInt);
    process.on('SIGTERM', stopTerm);
    const cleanup = () => {
      process.removeListener('SIGINT', stopInt);
      process.removeListener('SIGTERM', stopTerm);
    };
    child.once('error', error => {
      cleanup();
      reject(error);
    });
    child.once('close', (code, signal) => {
      cleanup();
      if (code === 0 && signal === null) resolve();
      else reject(new Error(`Golden seed suite failed (${signal ?? code})`));
    });
  });
}

async function main() {
  assert.deepEqual(process.argv.slice(2), files, 'golden runner requires the exact five suites');
  const url = process.env.DATABASE_URL;
  if (!url) {
    assert.notEqual(
      process.env.REQUIRE_JOURNAL_SCHEMA_PARITY,
      '1',
      'golden suite requires DATABASE_URL'
    );
    return runTests();
  }
  // The inherited stock service is never opened here. Golden owns a separate lifetime.
  await withOwnedGoldenService(async service => {
    await assertOwnedGoldenDatabase(service, service.databaseUrl);
    const childEnv = { ...process.env };
    for (const key of Object.keys(childEnv)) {
      if (key.includes('DATABASE_URL') || key.startsWith('PG') || key === 'SEED_TARGET_CONFIRM') {
        delete childEnv[key];
      }
    }
    childEnv.DATABASE_URL = service.databaseUrl;
    childEnv.REQUIRE_JOURNAL_SCHEMA_PARITY = '1';
    await withDisposableClient(
      service.databaseUrl,
      { applicationName: 'golden_suite_roles' },
      async admin => {
        const fixture = goldenRoleFixture(admin, service);
        const create = fixture.create.bind(fixture);
        await withGoldenSuiteRoles(
          {
            ...fixture,
            async create(capture) {
              await proveGoldenCaptureRollback(fixture);
              process.stdout.write('GOLDEN_POST_DDL_CAPTURE_ROLLBACK_PROVED\n');
              return create(capture);
            },
          },
          () => {
            assertGoldenServiceActive(service, service.databaseUrl);
            return runTests(childEnv);
          }
        );
      }
    );
  });
}

void main().catch(error => {
  console.error(
    error instanceof AggregateError ? 'GOLDEN_SUITE_CLEANUP_FAILED' : 'GOLDEN_SUITE_REFUSED'
  );
  process.exitCode = 1;
});
