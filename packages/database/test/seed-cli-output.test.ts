import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  decideGoldenNoReset,
  firstBuildTargetRefusal,
  SeedRunFailure,
  type SeedTransaction,
} from '../src/seed-first-build';
import { runSeedCli, type SeedCliDependencies } from '../src/seed';
import { TEST_CA_PEM } from './seed-tls-ca.fixture';

const marker = 'B2_PRIVATE_MARKER';
const hosted = {
  DATABASE_URL: 'postgres://postgres@db.wqfdihmugkesueisnpdy.supabase.co:5432/postgres',
  SEED_TARGET_CONFIRM: 'plan070:wqfdihmugkesueisnpdy',
  NODE_ENV: 'test' as const,
};

const ref = 'wqfdihmugkesueisnpdy';
const direct = hosted.DATABASE_URL;
const pooler = `postgres://postgres.${ref}@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`;
const confirmation = { SEED_TARGET_CONFIRM: hosted.SEED_TARGET_CONFIRM };

async function run(
  args: string[],
  env: NodeJS.ProcessEnv,
  overrides: Partial<SeedCliDependencies> = {}
) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  let status: number | undefined;
  let firstBuildCalls = 0;
  await runSeedCli(args, env, {
    assertSeedTargetAllowed: () => 'confirmed-non-local',
    runGoldenFirstBuild: async () => {
      firstBuildCalls++;
      assert.fail('first-build operation was not expected');
    },
    exitSeed: async code => {
      status = code;
    },
    console: {
      log: (...args) => stdout.push(args.join(' ')),
      error: (...args) => stderr.push(args.join(' ')),
    },
    ...overrides,
  });
  const output = [...stdout, ...stderr].join('\n');
  assert.ok(!output.includes(marker), 'a hosted stream disclosed input');
  return { output, status, firstBuildCalls };
}

test('unknown hosted mode is refused without echoing the argument or importing the database', async () => {
  const result = await run([marker], hosted);
  assert.match(result.output, /SEED_REFUSED reason=unknown-mode/);
  assert.equal(result.status, 1);
  assert.equal(result.firstBuildCalls, 0);
});

test('hosted RLS integration flag and wrong target are refused before database import', async () => {
  for (const [env, reason] of [
    [{ ...hosted, REQUIRE_RLS_INTEGRATION: '1' }, 'rls-integration-env'],
    [
      { ...hosted, DATABASE_URL: hosted.DATABASE_URL.replace('postgres@', '') + '?user=other' },
      'first-build-target',
    ],
  ] as const) {
    const result = await run(['golden'], env);
    assert.match(result.output, new RegExp(`SEED_REFUSED reason=${reason}`));
    assert.equal(result.status, 1);
    assert.equal(result.firstBuildCalls, 0);
  }
});

function runLegacyResetFailure(stage: 'seed' | 'receipt') {
  const path = mkdtempSync(join(tmpdir(), 'seed-reset-output-'));
  const ca = join(path, 'ca.pem');
  const source = `
    import assert from 'node:assert/strict';
    import { mock } from 'node:test';
    const load = async path => { const m = await import(path); return m.default ?? m; };
    const { runSeedCli } = await load('./src/seed.ts');
    const { assertSeedTargetAllowed, importSeedDatabase, exitSeed } = await load('./src/seed-target-guard.ts');
    const { db } = await importSeedDatabase();
    const { seedGoldenModules } = await load('./src/seed-golden/index.ts');
    const stage = ${JSON.stringify(stage)};
    const failure = new Error(${JSON.stringify(marker)});
    const insert = mock.method(db, 'insert', () => ({
      values: () => ({ onConflictDoUpdate: async () => { throw failure; } }),
    }));
    const cleanup = mock.method(seedGoldenModules, 'cleanup', async () => {
      if (stage === 'seed') throw failure;
    });
    const steps = Object.keys(seedGoldenModules).filter(name => name !== 'cleanup')
      .map(name => mock.method(seedGoldenModules, name, async () => {}));
    await runSeedCli(['golden', '--reset'], process.env, {
      assertSeedTargetAllowed,
      importSeedDatabase: async () => assert.fail('reset consulted a caller-supplied writer'),
      runGoldenFirstBuild: () => assert.fail('reset reached the classifier'),
      exitSeed: async status => {
        assert.equal(insert.mock.callCount(), stage === 'receipt' ? 1 : 0);
        assert.equal(cleanup.mock.callCount(), 1);
        assert.ok(steps.every(step => step.mock.callCount() === (stage === 'receipt' ? 1 : 0)));
        await exitSeed(status);
      },
      console,
    });
  `;
  try {
    writeFileSync(ca, TEST_CA_PEM);
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '--eval', source],
      {
        cwd: new URL('..', import.meta.url),
        env: {
          PATH: process.env.PATH,
          NODE_ENV: 'test',
          DATABASE_URL: 'postgres://postgres@seed-reset.example.test:5432/postgres',
          REQUIRE_RLS_INTEGRATION: '0',
          SEED_TARGET_CONFIRM: 'plan070:seed-reset.example.test',
          SEED_TARGET_SSL_ROOT_CERT: ca,
          E2E_PASSWORD: 'test-only-Seed-Reset-42',
        },
        encoding: 'utf8',
        timeout: 10_000,
      }
    );
    assert.ifError(result.error);
    const output = result.stdout + result.stderr;
    assert.ok(!output.includes(marker), 'a hosted stream disclosed input');
    return { output, status: result.status };
  } finally {
    rmSync(path, { recursive: true });
  }
}

test('hosted reset bypasses the classifier, suppresses a step error and exits nonzero', () => {
  const result = runLegacyResetFailure('seed');
  assert.match(result.output, /SEED_FAILED stage=seed/);
  assert.doesNotMatch(result.output, /Seed Complete/);
  assert.equal(result.status, 1);
});

test('hosted receipt failure exits nonzero before printing completion', () => {
  const result = runLegacyResetFailure('receipt');
  assert.match(result.output, /SEED_FAILED stage=receipt/);
  assert.doesNotMatch(result.output, /Seed Complete/);
  assert.equal(result.status, 1);
});

test('an injected classifier cannot send a disposable no-reset run to legacy cleanup', async () => {
  const invalidDecision = { action: 'seed' } as unknown as Awaited<
    ReturnType<SeedCliDependencies['runGoldenFirstBuild']>
  >;
  const result = await run(
    ['golden'],
    { DATABASE_URL: 'postgres://fixture@127.0.0.1/seed', NODE_ENV: 'test' },
    {
      assertSeedTargetAllowed: () => 'local',
      runGoldenFirstBuild: async () => invalidDecision,
    }
  );
  assert.match(result.output, /SEED_FAILED stage=classify/);
  assert.doesNotMatch(result.output, /Seed Complete/);
  assert.equal(result.status, 1);
});

test('hosted output emits only fixed receipt and catalog reason codes', async () => {
  for (const [result, line, status] of [
    [
      { action: 'skip', reason: 'receipt-present', version: marker },
      'SEED_SKIPPED reason=receipt-present',
      0,
    ],
    [
      { action: 'block', reason: 'unexpected-rows', detail: marker },
      'SEED_BLOCKED reason=unexpected-rows',
      1,
    ],
    [
      { action: 'block', reason: 'first-build-incomplete', detail: marker },
      'SEED_BLOCKED reason=first-build-incomplete',
      1,
    ],
  ] as const) {
    const captured = await run(['golden'], hosted, { runGoldenFirstBuild: async () => result });
    assert.ok(captured.output.includes(line));
    assert.equal(captured.status, status);
    assert.doesNotMatch(captured.output, /Seed Complete/);
  }
});

test('a non-contention classifier error is fatal and produces the classify stage', async () => {
  const result = await run(['golden'], hosted, {
    runGoldenFirstBuild: async () => {
      throw new SeedRunFailure('classify', { code: '57014', message: marker });
    },
  });
  assert.match(result.output, /SEED_FAILED stage=classify/);
  assert.equal(result.status, 1);
});

test('first-build admits both reviewed hosted endpoint forms with writer fallback', () => {
  for (const url of [direct, pooler]) {
    assert.equal(
      firstBuildTargetRefusal({ ...confirmation, DATABASE_URL: url }, 'confirmed-non-local'),
      undefined
    );
  }
});

test('first-build refuses other hosted endpoints and effective driver identities', () => {
  for (const env of [
    { DATABASE_URL: direct.replace(/\/postgres$/, '/other') },
    { DATABASE_URL: direct.replace(':5432', ':6543') },
    { DATABASE_URL: direct.replace('postgres@', '') + '?user=someone' },
    { DATABASE_URL: direct, DATABASE_URL_RLS: direct.replace(/\/postgres$/, '/other') },
    { DATABASE_URL: direct.replace(/\/postgres$/, ''), PGDATABASE: 'other' },
    {
      DATABASE_URL: direct.replace(ref, 'aaaaaaaaaaaaaaaaaaaa'),
      SEED_TARGET_CONFIRM: 'plan070:aaaaaaaaaaaaaaaaaaaa',
    },
  ]) {
    assert.equal(
      firstBuildTargetRefusal({ ...confirmation, ...env }, 'confirmed-non-local'),
      'first-build-target'
    );
  }
});

test('first-build refuses split loopback targets before import', () => {
  const url = 'postgres://postgres@127.0.0.1:5432/seed_a';
  assert.equal(
    firstBuildTargetRefusal(
      {
        DATABASE_URL: url,
        DATABASE_URL_RLS: url.replace('/seed_a', '/seed_b'),
      },
      'local'
    ),
    'split-target'
  );
});

test('the first-build entry starts with preflight and keeps claim issuance private', async () => {
  const source = readFileSync(new URL('../src/seed-golden/index.ts', import.meta.url), 'utf8');
  assert.match(
    source,
    /export async function runGoldenFirstBuild\(config: SeedConfig\)[^{]*\{\s*const target = assertSeedTargetAllowed\(process.env\);/
  );
  assert.doesNotMatch(source, /export (?:async )?function (?:issue|make|create)\w*Claim/);
  assert.equal('claimBaseline' in (await import('../src/seed-golden/index')), false);
  assert.equal('claimBaseline' in (await import('../src/seed-first-build')), false);
});

for (const reason of [
  'role-cannot-see-all-rows',
  'replication-role-differs',
  'search-path-differs',
  'schema-differs',
  'inventory-failed',
] as const) {
  test(`no-reset decisions return ${reason} before reading any rows`, async () => {
    const statements: string[] = [];
    const tx = {
      execute: async (query: SQL) => {
        const { sql: statement } = new PgDialect().sqlToQuery(query);
        statements.push(statement);
        if (statement.includes('rolsuper or rolbypassrls')) {
          return [{ sees_all: reason !== 'role-cannot-see-all-rows' }];
        }
        if (statement.includes('current_schemas')) {
          return [
            {
              matches: reason !== 'search-path-differs',
              origin: reason !== 'replication-role-differs',
              synchronous: reason !== 'inventory-failed',
              local_relations: reason !== 'schema-differs',
            },
          ];
        }
        if (statement.startsWith('set local')) return [];
        assert.fail('refusal reached a probe or another unchecked query');
      },
    };
    assert.deepEqual(await decideGoldenNoReset(tx as unknown as SeedTransaction), {
      action: 'block',
      reason,
    });
    assert.equal(statements[0], 'set local search_path = public');
    assert.ok(statements.every(statement => !/\bfrom public\./i.test(statement)));
  });
}
