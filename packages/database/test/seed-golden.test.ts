import assert from 'node:assert/strict';
import childProcess, { execFileSync, spawnSync } from 'node:child_process';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import test from 'node:test';
import { sql } from 'drizzle-orm';
import type { SeedTransaction } from '../src/seed-first-build';
import { PgDialect } from 'drizzle-orm/pg-core';

test('guarded disposable legal acceptance binds both serialized arrays as text before converting to jsonb', async () => {
  const require = createRequire(import.meta.url);
  const originalDriver = require('postgres');
  const driver = require.cache[require.resolve('postgres')];
  assert.ok(driver);
  const calls: { strings: TemplateStringsArray; values: unknown[] }[] = [];
  driver.exports = () =>
    Object.assign(
      (strings: TemplateStringsArray, ...values: unknown[]) => {
        const call = { strings, values };
        calls.push(call);
        return [call];
      },
      { end: async () => {} }
    );
  const previous = process.env;
  process.env = { DATABASE_URL: 'postgres://fixture@localhost/test_seed', NODE_ENV: 'test' };
  try {
    const module = await import('../src/seed-golden/index');
    assert.equal(Object.hasOwn(module, 'legalAcceptanceInsert'), false);
    const identities = [
      { id: 'member_fixture', tenantId: 'tenant_ks', email: 'member@example.test' },
    ];
    assert.deepEqual(await module.seedLegalAcceptance(identities), calls);
    const [call] = calls;
    assert.ok(call);
    const query = new PgDialect().sqlToQuery(sql(call.strings, ...call.values));
    const jsonBindings = [...query.sql.matchAll(/jsonb_to_recordset\(\$(\d+)::text::jsonb\)/g)].map(
      ([, position]) => query.params[Number(position) - 1]
    );
    assert.equal(jsonBindings.length, 2);
    assert.ok(jsonBindings.every(binding => typeof binding === 'string'));
    const [versions, members] = jsonBindings.map(binding => JSON.parse(binding));
    assert.ok(Array.isArray(versions) && versions.length > 0);
    assert.deepEqual(members, identities);
  } finally {
    process.env = previous;
    driver.exports = originalDriver;
  }
});

test('buildSeededMembershipCardIdentifiers returns deterministic values for seeded subscriptions', async () => {
  const seedGoldenModule = (await import('../src/seed-golden')) as {
    seedGolden?: (config: unknown) => Promise<void>;
    buildSeededMembershipCardIdentifiers?: (
      subscriptionId: string,
      tenantId: string
    ) => { cardNumber: string; qrCodeToken: string };
  };

  assert.equal(
    typeof seedGoldenModule.seedGolden,
    'function',
    'expected seed-golden to export the public seeder entrypoint'
  );

  assert.equal(
    typeof seedGoldenModule.buildSeededMembershipCardIdentifiers,
    'function',
    'expected seed-golden to export deterministic membership card helpers'
  );

  const buildSeededMembershipCardIdentifiers =
    seedGoldenModule.buildSeededMembershipCardIdentifiers!;

  const ksCard = buildSeededMembershipCardIdentifiers('sub_ks_a_1', 'tenant_ks');
  assert.deepEqual(ksCard, {
    cardNumber: 'ID-KS-SUB_KS_A_1',
    qrCodeToken: 'qr_sub_ks_a_1',
  });

  const pilotCard = buildSeededMembershipCardIdentifiers('sub_pilot_prishtina_01', 'pilot-mk');
  const expectedPilotQrCodeToken = ['qr', 'sub', 'pilot', 'prishtina', '01'].join('_');
  assert.deepEqual(pilotCard, {
    cardNumber: 'ID-PILOT-SUB_PILOT_PRISHTINA_01',
    qrCodeToken: expectedPilotQrCodeToken,
  });

  assert.deepEqual(
    buildSeededMembershipCardIdentifiers('sub_ks_a_1', 'tenant_ks'),
    buildSeededMembershipCardIdentifiers('sub_ks_a_1', 'tenant_ks'),
    'expected helper output to stay stable across repeated calls'
  );
});

test('seedGolden orchestrator preserves sequential module-call order', async t => {
  const { SEED_GOLDEN_STEP_ORDER, runSeedGoldenSteps } = await import('../src/seed-golden/index');
  const expectedOrder = [
    'cleanup',
    'tenants',
    'branches',
    'users',
    'agent-assignments',
    'memberships',
    'agent-settings',
    'claims',
    'leads',
    'tracking-tokens',
    'member-counters',
  ];
  const calls: string[] = [];
  const makeStep = (name: string) => async () => {
    calls.push(name);
  };

  t.mock.method(console, 'log', () => {});
  await runSeedGoldenSteps({} as never, {
    cleanup: makeStep('cleanup'),
    tenants: makeStep('tenants'),
    branches: makeStep('branches'),
    users: makeStep('users'),
    agentAssignments: makeStep('agent-assignments'),
    memberships: makeStep('memberships'),
    agentSettings: makeStep('agent-settings'),
    claims: makeStep('claims'),
    leads: makeStep('leads'),
    trackingTokens: makeStep('tracking-tokens'),
    memberCounters: makeStep('member-counters'),
  });

  assert.deepEqual(SEED_GOLDEN_STEP_ORDER, expectedOrder);
  assert.deepEqual(calls, expectedOrder);
});

test('golden steps refuse a foreign claim and a same-shape forged claim before any fixture step', async () => {
  const { runSeedGoldenSteps } = await import('../src/seed-golden/index');
  const writes: PropertyKey[] = [];
  const modules = new Proxy(
    {},
    {
      get: (_, property) => async () => {
        writes.push(property);
      },
    }
  ) as Parameters<typeof runSeedGoldenSteps>[1];
  const db = {};
  const context = { db } as Parameters<typeof runSeedGoldenSteps>[0];
  for (const claim of [{}, Object.freeze({ token: 'forged', tx: db })]) {
    await assert.rejects(
      runSeedGoldenSteps(context, modules, {
        claim: claim as import('../src/seed-first-build').FirstBuildClaim,
      }),
      /Seed failed at seed/
    );
  }
  assert.deepEqual(writes, []);
});

test('first-build legal acceptance refuses a forged claim before executing SQL', async () => {
  const { seedFirstBuildLegalAcceptance } = await import('../src/seed-golden/index');
  const db = { execute: () => assert.fail('a forged claim reached legal acceptance SQL') };
  const context = { db } as unknown as Parameters<typeof seedFirstBuildLegalAcceptance>[0];
  const claim = Object.freeze({ token: 'forged', tx: db });
  await assert.rejects(
    seedFirstBuildLegalAcceptance(
      context,
      claim as unknown as Parameters<typeof seedFirstBuildLegalAcceptance>[1]
    ),
    /Seed failed at seed/
  );
});

test('wire scanner splits queries and identifies data-modifying CTEs outside quotes and comments', async () => {
  const { observedStatements } = await import('./pg16/seed-wire-observer');
  const scan = (query: string) =>
    observedStatements(query).map(({ write, destructive }) => [write, destructive]);
  assert.deepEqual(scan('SELECT 1; DELETE FROM probe WHERE false;'), [
    [false, false],
    [true, true],
  ]);
  assert.deepEqual(scan('WITH d AS (DELETE FROM probe WHERE false RETURNING 1) SELECT 1'), [
    [true, true],
  ]);
  assert.deepEqual(scan('WITH n AS (SELECT 1) UPDATE probe SET id = 1'), [[true, false]]);
  assert.deepEqual(
    scan(
      `SELECT $$; DELETE$$, "TRUNCATE", E'a\\'b; UPDATE', 'x'';DELETE' /* ; /* DELETE */ MERGE */; -- INSERT\nSELECT 2`
    ),
    [
      [false, false],
      [false, false],
    ]
  );
});

test('wire scanner sees the SELECT and DELETE after comments containing unmatched quotes', async () => {
  const { observedStatements } = await import('./pg16/seed-wire-observer');
  for (const comment of ["-- ends in '\n", "/* outer /* nested */ ends in '*/ "]) {
    const statements = observedStatements(`${comment}SELECT 1; DELETE FROM probe WHERE false;`);
    assert.deepEqual(
      statements.map(statement => [statement.sql[0], statement.write, statement.destructive]),
      [
        ['select', false, false],
        ['delete', true, true],
      ]
    );
  }
});

test('Git receipt uses the checkout revision with an empty caller PATH', () => {
  const cwd = new URL('..', import.meta.url);
  const expected = execFileSync('/usr/bin/git', ['rev-parse', '--short', 'HEAD'], {
    cwd,
    encoding: 'utf8',
  }).trim();
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--eval',
      'import("./src/seed.ts").then(({default: cjs, ...esm}) => console.log((cjs ?? esm).getGitSha()))',
    ],
    {
      cwd,
      env: { PATH: '', NODE_ENV: 'test' },
      encoding: 'utf8',
      timeout: 10_000,
    }
  );
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout.trim(), expected);
});

test('Git receipt rejects malformed output and keeps subprocess diagnostics private', async t => {
  const { getGitSha } = await import('../src/seed-first-build');
  const execGit = t.mock.method(childProcess, 'execFileSync', () => 'malformed\n');
  syncBuiltinESMExports();
  try {
    assert.equal(getGitSha(), null);
    const [file, args, options] = execGit.mock.calls[0].arguments;
    assert.equal(file, '/usr/bin/git');
    assert.deepEqual(args, ['rev-parse', '--short', 'HEAD']);
    assert.deepEqual(options?.stdio, ['ignore', 'pipe', 'ignore']);
    assert.equal(options?.timeout, 5_000);
    assert.equal(options?.killSignal, 'SIGKILL');
    execGit.mock.mockImplementation(() => {
      throw new Error('Git timed out');
    });
    assert.equal(getGitSha(), null);
  } finally {
    execGit.mock.restore();
    syncBuiltinESMExports();
  }
});

test('ledger adapter keeps the original SQL and forwards parameters as bindings', async () => {
  const { ledgerSql } = await import('../src/seed-first-build');
  const tx = {
    execute: async (query: Parameters<SeedTransaction['execute']>[0]) => [
      new PgDialect().sqlToQuery(query as import('drizzle-orm').SQL),
    ],
  };
  const execute = ledgerSql(tx as SeedTransaction);
  assert.deepEqual(await execute`select ${'value'}, ${17}::integer`, [
    { sql: 'select $1, $2::integer', params: ['value', 17], typings: ['none', 'none'] },
  ]);
});

test('claim contention recognizes only 40001 and 23505 through three cause links', async () => {
  const { isClaimContention } = await import('../src/seed-first-build');
  for (const code of ['40001', '23505']) {
    let error = Object.assign(new Error('database error'), { code }) as Error;
    for (let depth = 0; depth <= 3; depth++) {
      assert.equal(isClaimContention(error), code);
      error = new Error('wrapper', { cause: error });
    }
    assert.equal(isClaimContention(error), undefined);
  }
  assert.equal(isClaimContention({ code: '57014' }), undefined);
});
