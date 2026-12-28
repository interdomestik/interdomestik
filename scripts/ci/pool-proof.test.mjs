import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { checkSources, requiredSelectors } from './pool-proof/contracts.mjs';
import './pool-proof/office.test-support.mjs';
import { overlaps } from './pool-proof/overlaps.mjs';
import { root } from './pool-proof/observer.mjs';
import { childProof } from './pool-proof/supervisor.mjs';
import { proofDirectory as dir, registerRuntimeCases } from './pool-proof/runtime.test-support.mjs';

const enabled = { REQUIRE_RLS_INTEGRATION: '1', REQUIRE_RLS_POOL_OF_ONE: '1' };
const alive = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
test('all registered selectors and their transitive edges are accounted for', () => {
  const { errors, application, denials, controls } = checkSources();
  assert.deepEqual(errors, []);
  const k1 = 'packages/database/test/k1-role-writer.rls.test.ts';
  assert.ok(requiredSelectors().includes(k1));
  assert.equal(application.has(k1), false);
  assert.equal(overlaps[k1], undefined);
  const catalog = 'packages/database/test/k1-role-writer-catalog.fixture.ts';
  assert.deepEqual(
    controls.filter(site => site.startsWith(catalog + ':') || site.startsWith(k1 + ':')),
    [
      catalog + ':12 inReleaseTransaction (K1 catalog rollback)',
      catalog + ':14 verifyK1ExpandShape (K1 catalog inspection)',
      catalog + ':17 inReleaseTransaction (K1 catalog rollback)',
      catalog + ':20 verifyK1ExpandShape (K1 catalog inspection)',
    ]
  );
  assert.ok(
    controls.includes(
      'packages/database/test/runtime-grants-fixture.ts:45 inspectReleaseRuntimeAcl (release ACL inspection)'
    )
  );
  const privacy = 'packages/database/test/pg/privacy-read-release.proof.ts';
  assert.deepEqual(
    controls.filter(site => site.startsWith(privacy + ':')),
    [
      privacy + ':120 inReleaseTransaction (privacy scratch transaction)',
      privacy + ':124 observeReleasePublicSchema (privacy catalog inspection)',
      privacy + ':125 verifiedReleaseLedger (privacy ledger inspection)',
      privacy + ':128 verifyPrivacyOwnerRights (privacy admission inspection)',
      privacy + ':141 inReleaseTransaction (privacy scratch transaction)',
      privacy + ':143 queryPrivacyRights (privacy rights measurement)',
    ]
  );
  assert.ok(
    controls.includes(
      'packages/database/test/e2e-runtime-role-grants.test.ts:34 inspectReleaseRuntimeAcl (release ACL inspection)'
    )
  );
  assert.ok(application.has('packages/database/test/wp11-notification-deliveries-rls.test.ts'));
  assert.ok(controls.some(s => s.includes('selectDomainEventsForRelay (owner timezone SQL)')));
  assert.equal(
    controls.filter(site => site.includes('lockClaimEvidenceObjects (isolation and lock ordering)'))
      .length,
    2
  );
  assert.deepEqual(denials, [
    'packages/database/test/office-agent-contact-readbacks.test-support.ts:96 contactRequestInboxCondition',
    'packages/database/test/wp11-verified-recipient-rls.test.ts:83 captureVerifiedRecipientInTx',
    'packages/database/test/wp11-verified-recipient-rls.test.ts:84 authorizeVerifiedRecipientInTx',
  ]);
  assert.ok(
    application.has('packages/domain-membership-billing/src/port/individual-sales.rls.test.ts')
  );
});
registerRuntimeCases(dir, enabled);
test('a fresh kernel import refuses the real oversized driver even with a configured role', t => {
  const path = join(root, 'packages/database/src/db.ts');
  const proof = childProof(path, 'server', {
    ...enabled,
    DB_RLS_ROLE: 'restricted',
    DATABASE_URL: 'postgresql://owner@127.0.0.1:1/interdomestik_test',
    DATABASE_URL_RLS: 'postgresql://restricted@127.0.0.1:1/interdomestik_test',
  });
  t.after(() => rmSync(proof.env.POOL_PROOF_DIR, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [...proof.args, '--import', 'tsx', path], {
    cwd: root,
    env: { ...proof.env, DB_MAX_CONNECTIONS: '4' },
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /queryClientAdmin observed max 4, expected 1/u);
});
test('a flag lost from a fresh child fails before its first application statement', t => {
  const path = join(dir(t), 'child.mjs');
  writeFileSync(path, "console.log('command entered')");
  for (const phase of ['command', 'record', 'verify', 'legacy', 'race-first', 'race-second']) {
    const proof = childProof(path, phase, {});
    t.after(() => rmSync(proof.env.POOL_PROOF_DIR, { recursive: true, force: true }));
    const env = { ...proof.env };
    delete env.REQUIRE_RLS_POOL_OF_ONE;
    const refused = spawnSync(process.execPath, [...proof.args, path], { env, encoding: 'utf8' });
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /pool-proof: missing proof envelope/u);
    assert.equal(refused.stdout, '');
    const naked = spawnSync(process.execPath, [path], { env: {}, encoding: 'utf8' });
    assert.equal(naked.status, 0);
    assert.throws(() => proof.accept(naked.pid), /missing attestation/u);
  }
});
test('the database unit command drops ambient URLs and bounds every test without filtering the glob', () => {
  const scripts = JSON.parse(
    readFileSync(join(root, 'packages/database/package.json'), 'utf8')
  ).scripts;
  const [environment, ...commands] = scripts['test:unit'].split(' tsx ');
  // Prepush also sets these PG-only requirements for the separate supervised RLS run.
  assert.equal(
    environment,
    'env -u DATABASE_URL -u DATABASE_URL_RLS -u REQUIRE_RLS_INTEGRATION -u REQUIRE_RLS_POOL_OF_ONE -u REQUIRE_RLS_COVERAGE -u REQUIRE_DOMAIN_EVENT_RELAY_SQL_PROOF'
  );
  assert.equal(commands.length, 1);
  assert.match(
    commands[0],
    /^--test --test-timeout=[1-9]\d* --test-concurrency=[1-9]\d* 'test\/\*\.test\.ts'$/u
  );
  assert.doesNotMatch(scripts['test:rls'], /env -u/u);
});

test('WP11 database cases and both split suites run under the required pool supervisor', () => {
  const files = new Set(requiredSelectors());
  for (const name of [
    'wp11-claim-response-order-rls',
    'wp11-claim-status-rls',
    'wp11-claim-status-overlap.rls',
    'wp11-notification-consumer-rls',
    'wp11-notification-deliveries-rls',
    'wp11-verified-recipient-rls',
    'wp11-verified-recipient-races-rls',
    'wp11-verified-recipient-overlap.rls',
    'notifications-preview-restricted-rls',
    'notifications-role-change-restricted-rls',
  ])
    assert.ok(files.has('packages/database/test/' + name + '.test.ts'), name);
  for (const name of ['cash-needs-info', 'cash-needs-info-rollback'])
    assert.ok(files.has('apps/web/src/actions/leads/' + name + '.rls.integration.test.ts'), name);
});

test('the supervisor rejects an invalid pair before launching another tsx selector', t => {
  mkdirSync(join(root, 'tmp'), { recursive: true });
  const base = mkdtempSync(join(root, 'tmp', '.pool-test-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const first = join(base, 'first.test.ts');
  const next = join(base, 'next.test.ts');
  const marker = join(base, 'ran');
  // The application edge requires a pair. A direct-SQL exit receipt is insufficient.
  writeFileSync(
    first,
    "import test from 'node:test'; function unused() { injectClients() } test('direct', () => {});"
  );
  writeFileSync(
    next,
    "import {writeFileSync} from 'node:fs'; writeFileSync(" + JSON.stringify(marker) + ", 'ran')"
  );
  const result = spawnSync(
    process.execPath,
    ['scripts/ci/pool-proof/run.mjs', 'tsx', '--test', first, next],
    {
      cwd: root,
      env: { ...enabled },
      encoding: 'utf8',
      timeout: 10000,
    }
  );
  assert.ifError(result.error);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /pool-proof: invalid pair .*first\.test\.ts/u);
  assert.equal(existsSync(marker), false);
});

test('a failed proof terminates the tsx child even if it holds a live handle', async t => {
  const base = dir(t);
  const file = join(base, 'failed.test.ts');
  const marker = join(base, 'pid');
  writeFileSync(
    file,
    `
    import test from 'node:test';
    import {writeFileSync} from 'node:fs';
    test('invalid client', () => {
      writeFileSync(${JSON.stringify(marker)}, String(process.pid));
      setTimeout(() => {}, 15000);
      throw new Error('pool-proof: invalid pair fixture');
    });`
  );
  const result = spawnSync(
    process.execPath,
    ['scripts/ci/pool-proof/run.mjs', 'tsx', '--test', file],
    {
      cwd: root,
      env: { ...enabled },
      encoding: 'utf8',
      timeout: 8000,
    }
  );
  assert.ifError(result.error);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /pool-proof: invalid pair fixture/u);
  const pid = Number(readFileSync(marker, 'utf8'));
  // The abort signal is delivered asynchronously; allow bounded reaping time, far below
  // the child's 15 s live handle, so a surviving child still fails.
  const deadline = Date.now() + 5000;
  while (alive(pid) && Date.now() < deadline) await new Promise(r => setTimeout(r, 50));
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
});

test('serial WP12 and WP13 proofs stay at one and the actual writer races have separate selectors', () => {
  const files = requiredSelectors();
  for (const stem of ['claim-authority-regrant-writer', 'claim-correspondence-inbound-pilot']) {
    const file = 'packages/database/test/' + stem;
    assert.ok(files.includes(file + '.test.ts'));
    assert.equal(overlaps[file + '.test.ts'], undefined);
    assert.match(readFileSync(join(root, file + '.test.ts'), 'utf8'), /,\s*1,\s*true\s*\)/u);
    const race = file + '-overlap.rls.test.ts';
    assert.ok(files.includes(race));
    assert.deepEqual(overlaps[race].slice(1), [2, 1]);
  }
  const acceptance = readFileSync(
    join(root, 'packages/database/test/legal-acceptance-command.test-support.ts'),
    'utf8'
  );
  assert.match(acceptance, /applicationName: 'wp13_acceptance', max: 1/u);
  const expiry =
    'packages/domain-membership-billing/src/expiry-deliveries/expiry-authorization-race.rls.test.ts';
  assert.deepEqual(overlaps[expiry], ['expiry-authorization-race', 2]);
});

test('a successful tsx batch retains every distinct file receipt and case count', t => {
  const base = dir(t);
  const files = ['one', 'two'].map(name => join(base, name + '.test.ts'));
  for (const file of files)
    writeFileSync(file, "import test from 'node:test';test('direct', () => {});");
  const result = spawnSync(
    process.execPath,
    ['scripts/ci/pool-proof/run.mjs', 'tsx', '--test', ...files],
    {
      cwd: root,
      env: { ...enabled },
      encoding: 'utf8',
      timeout: 10000,
    }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout.match(/runner results (.+)/u)[1]);
  assert.equal(report.complete, true);
  assert.deepEqual(
    report.files.map(row => row.passed),
    [1, 1]
  );
  assert.equal(result.stdout.match(/direct SQL/gu)?.length, 2);
});

test('same-pool writer races have independent overlap proofs alongside the serial selectors', () => {
  const files = requiredSelectors();
  for (const name of [
    'claim-information-requests',
    'draft-claim-attachment-rls',
    'free-start-drafts-repository',
    'member-email-identity-rls',
    'office-agent-contact-requests-rls',
  ]) {
    const stem = 'packages/database/test/' + name;
    const serial = stem + '.test.ts';
    const race = stem.replace(/-rls$/u, '') + '-overlap.rls.test.ts';
    assert.ok(files.includes(serial), serial);
    assert.equal(overlaps[serial], undefined);
    assert.ok(files.includes(race), race);
    assert.deepEqual(overlaps[race], [name, 2]);
    assert.ok(readFileSync(join(root, race), 'utf8').includes("overlap('" + name + "', 2)"));
  }
});
