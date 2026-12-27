import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { require as loadTypeScript } from 'tsx/cjs/api';

import {
  checkTarget,
  expectedMigrations,
  parseAnswer,
} from '../release-readiness/check-target.mjs';
import {
  evaluateSettings,
  evaluateStartReport,
  evaluateTenantReads,
  verdictOf,
} from '../release-readiness/evaluate-target.mjs';

const PROJECT = 'abcdefghijklmnopqrst';
const expected = {
  ...{ migrations: 130, newestMigration: 1_790_000_000_000, pilotTenant: 'tenant_mk' },
  ...{
    release: 'production',
    signInHosts: ['ida.interdomestik.com'],
    projectRef: PROJECT,
    opening: false,
  },
};
const settings = () => ({
  kind: 'target-settings',
  version: 1,
  project: PROJECT,
  reader: { seesEveryRow: true },
  server: { server_version_num: '170012', ssl: 'on', max_connections: '60' },
  apiRoles: ['anon', 'authenticated', 'service_role'].map(role => ({
    ...{ role, schemaUsage: false, relations: 0, functions: 0 },
  })),
  defaultGrants: [],
  definerFunctionsOpenToApi: [],
  runtimeRole: {
    ...{ login: true, superuser: false, bypassRls: false, createRole: false },
    ...{ createDatabase: false, replication: false, memberOf: [], owns: 0 },
    settings: [
      'statement_timeout=15s',
      'lock_timeout=5s',
      'idle_in_transaction_session_timeout=15s',
    ],
  },
  testRoles: [],
  tablesWithoutRowSecurity: [],
  policiesToReview: [],
  viewsWithOwnerRights: [],
  tenantDefaults: [],
  activeTenants: ['tenant_mk'],
  buckets: ['claim-evidence false 52428800', 'policies false 15000000'],
  counts: {
    ...{ migrations: 130, newestMigration: 1_790_000_000_000, users: 4, testUsers: 0 },
    ...{ providerUsers: 0, storagePolicies: 0 },
  },
});
const reads = () => ({
  ...{ kind: 'tenant-reads', version: 1, project: PROJECT },
  ...{ tenant: null, tables: 90, visible: {} },
  ...{ login: 'interdomestik_runtime_rls', actsAs: 'interdomestik_runtime_rls' },
});
const report = () => ({
  ...{ kind: 'startup-settings', version: 1, release: 'production', problems: [] },
  ...{ door: 'https://ida.interdomestik.com', signInHosts: ['ida.interdomestik.com'] },
  ...{ publicTenant: 'tenant_mk', projectRef: PROJECT, tenantLogin: 'interdomestik_runtime_rls' },
});
const failing = findings =>
  findings.filter(({ status }) => status === 'fail').map(({ title }) => title);

test('a target that meets the baseline passes, and the last check asks for a person', () => {
  assert.equal(verdictOf(evaluateSettings(settings(), expected)), 'PASS');
  assert.equal(verdictOf(evaluateSettings(settings(), { ...expected, opening: true })), 'REVIEW');
  assert.equal(verdictOf(evaluateTenantReads(reads(), expected)), 'PASS');
  assert.equal(verdictOf(evaluateStartReport(report(), expected)), 'PASS');
});

const wrongSettings = [
  ['another project', d => (d.project = 'zyxwvutsrqponmlkjihg'), /expected project/u],
  ['an unmarked database', d => (d.project = null), /expected project/u],
  ['no API role read', d => (d.apiRoles = []), /API roles hold nothing/u],
  ['one API role not read', d => d.apiRoles.pop(), /API roles hold nothing/u],
  ['uncounted API rights', d => delete d.apiRoles[0].relations, /API roles hold nothing/u],
  ['API rights', d => (d.apiRoles[0].relations = 60), /API roles hold nothing/u],
  ['schema usage', d => (d.apiRoles[0].schemaUsage = true), /API roles hold nothing/u],
  [
    'default rights',
    d => d.defaultGrants.push({ owner: 'postgres', grantee: 'anon', type: 'r' }),
    /New objects/u,
  ],
  ['owner-rights function', d => d.definerFunctionsOpenToApi.push('public.f'), /owner rights/u],
  ['bypass', d => (d.runtimeRole.bypassRls = true), /cannot bypass/u],
  ['ownership', d => (d.runtimeRole.owns = 1), /cannot bypass/u],
  ['membership', d => d.runtimeRole.memberOf.push('postgres'), /cannot bypass/u],
  ['no role', d => (d.runtimeRole = null), /cannot bypass/u],
  ['no lock limit', d => d.runtimeRole.settings.splice(1, 1), /three time limits/u],
  ['longer limit', d => (d.runtimeRole.settings[0] = 'statement_timeout=0'), /three time limits/u],
  ['test role', d => d.testRoles.push('interdomestik_rls_test'), /No test role/u],
  ['open table', d => d.tablesWithoutRowSecurity.push('t'), /row security and a policy/u],
  ['owner view', d => d.viewsWithOwnerRights.push('v'), /Every view/u],
  ['storage policy', d => (d.counts.storagePolicies = 6), /No storage policy/u],
  ['public bucket', d => (d.buckets[0] = 'claim-evidence true 52428800'), /private buckets/u],
  ['missing migration', d => (d.counts.migrations = 129), /Every migration/u],
  ['other journal', d => (d.counts.newestMigration = 5), /newest migration/u],
  ['default tenant', d => d.tenantDefaults.push('claim'), /default tenant/u],
  ['second tenant', d => d.activeTenants.push('tenant_ks'), /pilot entity is active/u],
  ['test user', d => (d.counts.testUsers = 1), /No test user/u],
  ['provider user', d => (d.counts.providerUsers = 1), /provider sign-in/u],
  ['unread provider users', d => (d.counts.providerUsers = null), /provider sign-in/u],
  ['plain connections', d => (d.server.ssl = 'off'), /encrypted/u],
  ['old server', d => (d.server.server_version_num = '160004'), /major version/u],
  ['partial reader', d => (d.reader.seesEveryRow = false), /reader sees/u],
];
for (const [name, change, title] of wrongSettings) {
  test(`database settings: ${name} fails its own control only`, () => {
    const document = settings();
    change(document);
    const failed = failing(evaluateSettings(document, expected));
    assert.equal(failed.length, 1, failed.join('; '));
    assert.match(failed[0], title);
  });
}

test('a policy that does not name the tenant setting asks for a review, never a pass', () => {
  const document = { ...settings(), policiesToReview: ['claim: open'] };
  assert.equal(verdictOf(evaluateSettings(document, expected)), 'REVIEW');
});

test('missing parts, another document and an empty answer never pass', () => {
  const parts = Object.keys(settings()).filter(key => !['kind', 'version'].includes(key));
  for (const part of parts) {
    const document = settings();
    delete document[part];
    assert.equal(verdictOf(evaluateSettings(document, expected)), 'FAIL', part);
  }
  for (const other of [null, {}, [], { kind: 'target-settings', version: 2 }]) {
    assert.equal(verdictOf(evaluateSettings(other, expected)), 'FAIL');
    assert.equal(verdictOf(evaluateTenantReads(other, expected)), 'FAIL');
    assert.equal(verdictOf(evaluateStartReport(other, expected)), 'FAIL');
  }
  assert.equal(verdictOf([]), 'FAIL');
});

test('tenant reads without a part never pass, and unread rows are not zero rows', () => {
  for (const part of Object.keys(reads())) {
    const document = reads();
    delete document[part];
    assert.equal(verdictOf(evaluateTenantReads(document, expected)), 'FAIL', part);
  }
  for (const visible of [null, [], '', 0]) {
    assert.equal(verdictOf(evaluateTenantReads({ ...reads(), visible }, expected)), 'FAIL');
  }
});

test('tenant reads fail on a row, login, tenant, project or number of tables that is wrong', () => {
  for (const change of [
    { visible: { claim: 3 } },
    { login: 'postgres' },
    { actsAs: 'postgres' },
    { tenant: 'tenant_mk' },
    { tables: 0 },
    { tables: '90' },
    { project: 'zyxwvutsrqponmlkjihg' },
    { project: null },
  ]) {
    assert.equal(verdictOf(evaluateTenantReads({ ...reads(), ...change }, expected)), 'FAIL');
  }
});

test('the start report fails on another door, a second trusted host, project, tenant or problem', () => {
  for (const change of [
    { door: 'https://www.interdomestik.com' },
    { signInHosts: ['ida.interdomestik.com', 'interdomestik.com'] },
    { signInHosts: 'ida.interdomestik.com' },
    { projectRef: 'zyxwvutsrqponmlkjihg' },
    { publicTenant: null },
    { release: 'staging' },
    { tenantLogin: 'postgres' },
    { problems: [{ name: 'CRON_SECRET', reason: 'missing' }] },
  ]) {
    assert.equal(verdictOf(evaluateStartReport({ ...report(), ...change }, expected)), 'FAIL');
  }
});

/** The report of the application itself, printed at its start, and never a copy written here. */
const { assertStartupSettings } = loadTypeScript(
  '../../apps/web/src/lib/startup-settings/startup-check.ts',
  import.meta.url
);
const { completeProductionEnv, OTHER_REF } = loadTypeScript(
  '../../apps/web/src/lib/startup-settings/startup-settings.fixture.ts',
  import.meta.url
);
const started = {
  production: completeProductionEnv('ida.interdomestik.com'),
  staging: {
    ...completeProductionEnv('staging.interdomestik.com'),
    ...{ VERCEL_ENV: 'preview', INTERDOMESTIK_DEPLOY_ENV: 'staging' },
    SUPABASE_PRODUCTION_PROJECT_REF: OTHER_REF,
  },
};
for (const [target, env] of Object.entries(started)) {
  test(`the real start report of ${target} passes the real check, and no other host list does`, () => {
    let log = '';
    assertStartupSettings(env, {}, line => (log += `${line}\n`));
    const document = settings();
    Object.assign(document.counts, expectedMigrations());
    const judge = start => {
      const answers = { settings: JSON.stringify(document), reads: JSON.stringify(reads()), start };
      const files = { settings: 'settings', 'tenant-reads': 'reads', 'start-report': 'start' };
      const options = { target, 'pilot-tenant': 'tenant_mk', project: PROJECT, ...files };
      return checkTarget(options, file => answers[file]);
    };
    const result = judge(log);
    assert.equal(result.verdict, 'PASS', failing(result.findings).join('; '));

    const printed = parseAnswer(log);
    const { signInHosts } = printed;
    const wrong = [
      ['ida.example.test', ...signInHosts.slice(1)],
      signInHosts.slice(1),
      [...signInHosts, 'www.interdomestik.com'],
      [...signInHosts, signInHosts[0]],
      [signInHosts.join(', ')].concat('x'),
      ...(signInHosts.length > 1 ? [[signInHosts.toSorted().join(', ')]] : []),
    ];
    for (const hosts of wrong) {
      const { findings } = judge(JSON.stringify({ ...printed, signInHosts: hosts }));
      assert.deepEqual(failing(findings), ['Sign-in trusts exactly the hosts of this release']);
    }
    const reordered = { ...printed, signInHosts: signInHosts.toReversed() };
    assert.equal(judge(JSON.stringify(reordered)).verdict, 'PASS');
    const door = { ...printed, door: 'https://interdomestik.com' };
    assert.deepEqual(failing(judge(JSON.stringify(door)).findings), [
      'The application serves the one door',
    ]);
  });
}

test('the real report of one environment fails as the answer of the other', () => {
  let log = '';
  assertStartupSettings(started.staging, {}, line => (log += line));
  const failed = failing(evaluateStartReport(parseAnswer(log), expected));
  assert.equal(failed.length, 3, failed.join('; '));
});

test('answers are read as a document, a log line, or the one cell of an SQL editor', () => {
  const line = `12:00 info [startup-settings] ${JSON.stringify(report())}\nnext line`;
  assert.deepEqual(parseAnswer(line), report());
  assert.deepEqual(parseAnswer(JSON.stringify([{ target_settings: settings() }])), settings());
  const cell = JSON.stringify({ tenant_reads: JSON.stringify(reads()) });
  assert.deepEqual(parseAnswer(cell), reads());
});

test('the command compares with this checkout and wants every answer before the opening', () => {
  const journal = expectedMigrations();
  const document = settings();
  Object.assign(document.counts, journal);
  const options = { target: 'production', 'pilot-tenant': 'tenant_mk', project: PROJECT };
  const answers = { settings: document, reads: reads(), start: report() };
  const read = file => JSON.stringify(answers[file]);
  const all = { settings: 'settings', 'tenant-reads': 'reads', 'start-report': 'start' };
  assert.equal(checkTarget({ ...options, ...all }, read).verdict, 'PASS');
  const other = { ...options, ...all, project: 'zyxwvutsrqponmlkjihg' };
  assert.equal(failing(checkTarget(other, read).findings).length, 3);
  // A part of the answers is a look on the way, never a pass.
  assert.equal(checkTarget({ ...options, settings: 'settings' }, read).verdict, 'REVIEW');
  const early = checkTarget({ ...options, settings: 'settings', opening: true }, read);
  assert.deepEqual(failing(early.findings), ['The answer tenant-reads', 'The answer start-report']);
  const none = checkTarget({ ...options, opening: true }, read);
  assert.equal(none.verdict, 'FAIL');
  assert.equal(failing(none.findings).length, 3);
  assert.throws(() => checkTarget(options, read), /Usage/u);
  assert.throws(() => checkTarget({ ...options, target: 'other', ...all }, read), /Usage/u);
  assert.throws(() => checkTarget({ ...options, project: 'B', ...all }, read), /Usage/u);
});

test('each query is one SELECT without a statement that writes', () => {
  for (const name of ['target-settings', 'tenant-reads']) {
    const text = readFileSync(
      new URL(`../release-readiness/${name}.sql`, import.meta.url),
      'utf8'
    ).replaceAll(/^--.*$/gmu, '');
    assert.equal(text.trim().split(';').filter(Boolean).length, 1, name);
    assert.match(text.trim(), /^with\b/u);
    assert.doesNotMatch(
      text.replaceAll(/'[^']*'/gu, ''),
      /\b(?:insert|update|delete|alter|create|drop|grant|truncate|set|call|do)\b/iu
    );
  }
});
