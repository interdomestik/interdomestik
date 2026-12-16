import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { classifyJournalBaseline, decideGoldenNoReset } from '../src/seed-first-build';
import type { BaselineMiss, SeedTransaction } from '../src/seed-first-build';
import { runSeedCli } from '../src/seed';
import { readReleaseJournal } from '../src/release-journal-ledger';
import { observedStatements } from './pg/seed-wire-observer';

const ref = 'wqfdihmugkesueisnpdy';
const direct = `postgres://postgres@db.${ref}.supabase.co:5432/postgres`;
const hosted = { SEED_TARGET_CONFIRM: `plan070:${ref}` };
type Scenario = {
  major?: number;
  facts?: string[];
  seesAll?: boolean;
  sessionMatches?: boolean;
  resolvesInPublic?: boolean;
  receipt?: string;
  populated?: string;
  extraRelation?: string;
  rows?: Record<string, (typeof defaultRows)[string]>;
  shortLedger?: boolean;
  ledgerError?: boolean;
  queryError?: boolean;
};

const commonTime = '2026-01-01 00:00:00+00';
const uuid = 'd54f6901-da46-4bed-8b4a-ac2d3d774ab8';
const otherUuid = '72ef49c3-a564-4f5c-9bbb-987fcd3ba8bc';
function fixtureRow(projection: Record<string, string>, times = [commonTime], ids: string[] = []) {
  return { projection, times, ids, valid_time: true };
}

const defaultRows: Record<string, ReturnType<typeof fixtureRow>[]> = {
  tenants: [
    fixtureRow({ id: 'tenant_ks', code: 'KS' }, [commonTime, commonTime]),
    fixtureRow({ id: 'tenant_mk', code: 'MK' }, [commonTime, commonTime]),
  ],
  default_booking_links: [fixtureRow({ id: 'ks_booking', legal_entity_id: 'tenant_ks' })],
  marketing_hosts: [fixtureRow({ id: 'ks_host', host: 'ks.example.test' })],
  exchange_rate_books: [
    fixtureRow({ tenant_id: 'tenant_ks' }, [], [uuid]),
    fixtureRow({ tenant_id: 'tenant_mk' }, [], [otherUuid]),
  ],
};
const facts = ['["relation","user"]', '["enum","document_category",["photo","other"]]'];
const journal = readReleaseJournal(fileURLToPath(new URL('../drizzle', import.meta.url)));

function fakeCatalog(scenario: Scenario = {}, queries: string[] = []) {
  const rows = scenario.rows ?? defaultRows;
  const tables = [
    'user',
    'seed_meta',
    'claim_counters',
    'member_counters',
    'agent_settings',
    ...Object.keys(defaultRows),
  ];
  if (scenario.extraRelation) tables.push(scenario.extraRelation);
  const tx = {
    async execute(query: SQL) {
      const { sql: statement } = new PgDialect().sqlToQuery(query);
      queries.push(statement);
      if (statement.includes('rolsuper or rolbypassrls'))
        return [{ sees_all: scenario.seesAll ?? true }];
      if (statement.includes('current_schemas')) {
        assert.equal(queries.at(-2), 'set local synchronous_commit = on');
        assert.match(statement, /pg_catalog\.pg_my_temp_schema\(\) = 0/);
        assert.match(
          statement,
          /pg_catalog\.to_regclass\(pg_catalog\.quote_ident\(r\.relname\)\) is distinct from r\.oid::regclass/
        );
        return [
          {
            matches: scenario.sessionMatches !== false && scenario.resolvesInPublic !== false,
            origin: true,
            synchronous: true,
            local_relations: true,
          },
        ];
      }
      if (statement.includes('schema_owner_oid')) {
        if (scenario.ledgerError) throw new Error('fixture ledger catalog failure');
        return [
          {
            schema_count: 1,
            table_count: 1,
            sequence_count: 1,
            current_role_oid: '42',
            schema_owner_oid: '42',
            schema_owner_name: 'fixture_owner',
            table_owner_oid: '42',
            sequence_owner_oid: '42',
            schema_acl_ok: true,
            table_acl_ok: true,
            sequence_acl_ok: true,
            table_shape_ok: true,
          },
        ];
      }
      if (statement.includes('from drizzle.__drizzle_migrations as ledger')) {
        return (scenario.shortLedger ? journal.slice(0, -1) : journal).map((migration, index) => ({
          id: String(index + 1),
          hash: migration.hash,
          created_at: String(migration.folderMillis),
        }));
      }
      if (statement.includes("current_setting('server_version_num')"))
        return [{ major: scenario.major ?? 16 }];
      if (statement.includes('facts(fact)'))
        return (scenario.facts ?? facts).map(fact => ({ fact }));
      if (statement.includes('select relname, relkind'))
        return tables.map(relname => ({ relname, relkind: 'r' }));
      if (statement.startsWith('set local')) return [];
      if (statement.includes('select version from public.seed_meta'))
        return scenario.receipt === undefined ? [] : [{ version: scenario.receipt }];
      if (scenario.queryError)
        throw new Error('fixture query failure', { cause: { code: '42501' } });
      const table = /public\."([^"]+)"/.exec(statement)?.[1];
      assert.ok(table, 'fixture saw an unexpected query');
      if (statement.includes(' as present')) {
        const present =
          table === 'tenants' ? rows.tenants.length > 0 : scenario.populated === table;
        return [{ present }];
      }
      return rows[table] ?? [];
    },
  };
  return tx as SeedTransaction;
}

const pins = {
  fingerprints: { '16': createHash('sha256').update(JSON.stringify(facts)).digest('hex') },
  tables: Object.fromEntries(
    Object.entries(defaultRows).map(([table, rows]) => [
      table,
      {
        relkind: 'r',
        key: ['id'],
        timestamps: [],
        uuids: [],
        rows: rows.map(row => row.projection),
      },
    ])
  ),
};

test('accepts an exact baseline using the real full-journal verifier', async () => {
  const queries: string[] = [];
  assert.equal(journal.length, 127);
  assert.deepEqual(await classifyJournalBaseline(fakeCatalog({}, queries), pins), {
    baseline: true,
  });
  assert.match(queries.join('\n'), /md5\(pg_get_functiondef\(p.oid\)\)/);
});

const refusals: [string, Scenario, BaselineMiss][] = [
  ['an altered schema fact', { facts: [...facts, '["view","unexpected"]'] }, 'schema-differs'],
  ['an unsupported major', { major: 18 }, 'schema-differs'],
  ['a missing ledger entry', { shortLedger: true }, 'ledger-not-full-journal'],
  ['a ledger catalog query error', { ledgerError: true }, 'ledger-not-full-journal'],
  ['a restricted role', { seesAll: false }, 'role-cannot-see-all-rows'],
  ['an extra search-path schema', { sessionMatches: false }, 'search-path-differs'],
  ['a relation resolving outside public', { resolvesInPublic: false }, 'search-path-differs'],
  ['an inventory query failure', { queryError: true }, 'inventory-failed'],
  ...['user', 'seed_meta', 'claim_counters', 'member_counters', 'agent_settings'].map(
    (populated): [string, Scenario, BaselineMiss] => [
      `a row in unpinned ${populated}`,
      { populated },
      'unexpected-rows',
    ]
  ),
  [
    'an extra tenant',
    { rows: { ...defaultRows, tenants: [...defaultRows.tenants, defaultRows.tenants[0]] } },
    'pinned-rows-differ',
  ],
  [
    'one tenant fewer',
    { rows: { ...defaultRows, tenants: defaultRows.tenants.slice(1) } },
    'pinned-rows-differ',
  ],
  [
    'unequal migration times across tables',
    {
      rows: {
        ...defaultRows,
        marketing_hosts: [{ ...defaultRows.marketing_hosts[0], times: ['2025-01-01 00:00:00+00'] }],
      },
    },
    'pinned-rows-differ',
  ],
  [
    'a nonfinite migration time',
    {
      rows: {
        ...defaultRows,
        marketing_hosts: [
          { ...defaultRows.marketing_hosts[0], times: ['infinity'], valid_time: false },
        ],
      },
    },
    'pinned-rows-differ',
  ],
  [
    'a duplicated generated UUID',
    {
      rows: {
        ...defaultRows,
        exchange_rate_books: defaultRows.exchange_rate_books.map(row => ({ ...row, ids: [uuid] })),
      },
    },
    'pinned-rows-differ',
  ],
];
for (const [table, key, value] of [
  ['tenants', 'code', 'XK'],
  ['default_booking_links', 'legal_entity_id', 'tenant_mk'],
  ['marketing_hosts', 'host', 'different.example.test'],
]) {
  const rows = {
    ...defaultRows,
    [table]: defaultRows[table].map((row, index) =>
      index === 0 ? { ...row, projection: { ...row.projection, [key]: value } } : row
    ),
  };
  refusals.push([`same-count drift in ${table}.${key}`, { rows }, 'pinned-rows-differ']);
}
for (const [name, scenario, reason] of refusals) {
  test(`baseline refuses ${name} with ${reason}`, async () => {
    const actual = await classifyJournalBaseline(fakeCatalog(scenario), pins);
    assert.equal(actual.baseline, false);
    if (!actual.baseline) assert.equal(actual.reason, reason);
    if (scenario.queryError)
      assert.deepEqual(actual, { baseline: false, reason, sqlState: '42501' });
  });
}

test('no-reset decisions distinguish the journal baseline, anomalous databases, claims and ordinary receipts', async () => {
  const emptyTenants = { ...defaultRows, tenants: [] };
  const decide = (scenario: Scenario) => decideGoldenNoReset(fakeCatalog(scenario), pins);
  assert.deepEqual(await decide({}), { action: 'first-build' });
  assert.deepEqual(await decide({ receipt: 'current', populated: 'user', rows: emptyTenants }), {
    action: 'skip',
    reason: 'receipt-present',
  });
  for (const [scenario, reason] of [
    [{ receipt: 'first-build-claimed', rows: emptyTenants }, 'first-build-incomplete'],
    [{ receipt: 'current', rows: emptyTenants }, 'receipt-without-users'],
    [{ rows: emptyTenants, populated: 'claim_counters' }, 'not-journal-baseline'],
    [{ rows: emptyTenants, sessionMatches: false }, 'search-path-differs'],
    [{ queryError: true }, 'inventory-failed'],
  ] as const) {
    assert.deepEqual(await decide(scenario), { action: 'block', reason });
  }
  assert.deepEqual(await decide({ shortLedger: true }), {
    action: 'block',
    reason: 'ledger-not-full-journal',
    detail: undefined,
  });
  const counters = await decide({ populated: 'claim_counters' });
  assert.equal(counters.action, 'block');
  assert.equal(counters.reason, 'unexpected-rows');
});

test('CLI blocks empty users and tenants on every target and suppresses hosted database text', async () => {
  const marker = 'B2_PRIVATE_DETAIL';
  const empty = { rows: { ...defaultRows, tenants: [] }, shortLedger: true };
  const remote = 'confirmed-non-local';
  for (const [target, scenario, reason, status] of [
    ['local', empty, 'not-journal-baseline', 1],
    ['confirmed-ci', empty, 'not-journal-baseline', 1],
    [remote, empty, 'not-journal-baseline', 1],
    [remote, { populated: marker, extraRelation: marker }, 'unexpected-rows', 1],
    [remote, { populated: 'user', receipt: marker }, 'receipt-present', 0],
  ] as const) {
    const queries: string[] = [];
    const lines: string[] = [];
    const capture = (line: string) => lines.push(line);
    const env: NodeJS.ProcessEnv =
      target === remote
        ? { ...hosted, DATABASE_URL: direct, NODE_ENV: 'test' }
        : { DATABASE_URL: 'postgres://fixture@127.0.0.1/seed', NODE_ENV: 'test' };
    let exitStatus: number | undefined;
    await runSeedCli(['golden'], env, {
      assertSeedTargetAllowed: () => target,
      runGoldenFirstBuild: () => decideGoldenNoReset(fakeCatalog(scenario, queries), pins),
      exitSeed: async code => {
        exitStatus = code;
      },
      console: { log: capture, error: capture },
    });
    const outcome = status === 0 ? 'SEED_SKIPPED' : 'SEED_BLOCKED';
    assert.ok(lines.includes(`${outcome} reason=${reason}`), target);
    assert.equal(exitStatus, status, target);
    assert.doesNotMatch(lines.join('\n'), new RegExp(`${marker}|Seed Complete`));
    assert.equal(queries.flatMap(observedStatements).filter(({ write }) => write).length, 0);
  }
});
