// Behaviour of the managed WP-18 harness that needs no server: which clusters it accepts, that its
// logins are removed on success and failure, and that its secret checks can fail.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { require as load } from 'tsx/cjs/api';

const GATE = '../../apps/web/e2e/gate/';
const { withExclusiveCluster } = load(`${GATE}wp18-harness-cluster.ts`, import.meta.url);
const { assertAbsent, assertResultsClean, credentialForms } = load(
  `${GATE}wp18-harness-attestation.ts`,
  import.meta.url
);

/** A maintenance connection that answers from `state` and records what it is asked to change. */
function cluster(state = {}) {
  const facts = {
    superuser: true,
    lock: true,
    databases: [],
    roles: [],
    dropsRoles: true,
    ...state,
  };
  const changes = [];
  const answer = text => {
    if (/rolsuper/u.test(text)) return [{ rolsuper: facts.superuser }];
    if (/pg_try_advisory_lock/u.test(text)) return [{ acquired: facts.lock }];
    if (/not datistemplate/u.test(text)) return facts.databases.map(name => ({ name }));
    if (/starts_with\(rolname/u.test(text)) return facts.roles.map(name => ({ name }));
    if (/aclexplode/u.test(text)) return ['postgres', 'template1'].map(name => ({ name }));
    changes.push(text.replace(/\s+/gu, ' ').trim());
    return [];
  };
  const admin = (first, ...values) =>
    Array.isArray(first)
      ? Promise.resolve(answer(String.raw({ raw: first }, ...values)))
      : `<${first}>`;
  admin.unsafe = text => {
    changes.push(text);
    if (facts.dropsRoles) facts.roles = [];
    return Promise.resolve([]);
  };
  return { admin, facts, changes };
}
const REVOKED = ['postgres', 'template1'].map(
  name => `revoke connect on database <${name}> from public`
);
const RESTORED = ['postgres', 'template1'].map(
  name => `grant connect on database <${name}> to public`
);
const CREATED = ['interdomestik_e2e_runtime', 'interdomestik_wp18_identity_0123456789ab'];
const DROPPED = 'drop role ' + CREATED.map(name => JSON.stringify(name)).join(', ');

test('a shared, busy or unprivileged cluster is refused before anything changes', async () => {
  for (const [state, reason] of [
    [{ databases: ['interdomestik_test'] }, /holds another database/u],
    [{ roles: ['interdomestik_runtime_rls'] }, /holds an interdomestik role/u],
    [{ lock: false }, /another managed run/u],
    [{ superuser: false }, /needs a superuser/u],
  ]) {
    const { admin, changes } = cluster(state);
    let started = false;
    const work = () => {
      started = true;
      return Promise.resolve();
    };
    await assert.rejects(withExclusiveCluster(admin, work), reason);
    assert.equal(started, false);
    assert.deepEqual(changes, []);
  }
});

test('every login the run created is removed after success and after failure', async () => {
  for (const failure of [null, new Error('managed run failed')]) {
    const { admin, facts, changes } = cluster();
    const run = withExclusiveCluster(admin, () => {
      assert.deepEqual(changes, REVOKED, 'no database may admit PUBLIC while the logins exist');
      facts.roles = [...CREATED];
      return failure ? Promise.reject(failure) : Promise.resolve('proof');
    });
    if (failure) await assert.rejects(run, failure);
    else assert.equal(await run, 'proof');
    assert.deepEqual(changes, [...REVOKED, DROPPED, ...RESTORED]);
    assert.deepEqual(facts.roles, []);
  }
});

test('a leftover login or database fails a run that otherwise succeeded', async () => {
  for (const [state, leave, reason] of [
    [{ dropsRoles: false }, facts => (facts.roles = CREATED), /a login outlived/u],
    [{}, facts => (facts.databases = ['wp18_managed_x']), /database was not removed/u],
  ]) {
    const { admin, facts } = cluster(state);
    await assert.rejects(
      withExclusiveCluster(admin, () => Promise.resolve(leave(facts))),
      reason
    );
  }
});

test('a failed run with a failed cleanup reports both', async () => {
  const { admin, facts } = cluster({ dropsRoles: false });
  const run = withExclusiveCluster(admin, () => {
    facts.roles = CREATED;
    return Promise.reject(new Error('managed run failed'));
  });
  await assert.rejects(run, error => {
    assert.ok(error instanceof AggregateError);
    assert.match(error.errors.map(String).join('\n'), /managed run failed[\s\S]*outlived/u);
    return true;
  });
});

test('the setup credential is found in every spelling, and its value is never reported', t => {
  const url = 'postgresql://owner:p%40ss-word-1@127.0.0.1:5432/postgres';
  const secrets = credentialForms(url);
  for (const leak of [
    `ADMIN_URL=${url}`,
    'ADMIN_URL=postgresql://owner:p%40ss-word-1@127.0.0.1:5432/other',
    'owner:p@ss-word-1@127.0.0.1',
  ])
    assert.throws(
      () => assertAbsent('the app process', leak, secrets),
      error => /reached the app process/u.test(error.message) && !error.message.includes('ss-word')
    );
  assertAbsent('the app process', 'DATABASE_URL=postgresql://other:login@127.0.0.1/x', secrets);
  assert.throws(() => credentialForms('postgresql://owner@127.0.0.1:5432/postgres'), /password/u);
  assert.throws(() => assertAbsent('the app process', '', []), /no secret/u);

  const directory = mkdtempSync(path.join(tmpdir(), 'wp18-results-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  assert.throws(() => assertResultsClean(directory, secrets), /no result/u);
  writeFileSync(path.join(directory, 'report.json'), '{}');
  assert.equal(assertResultsClean(directory, secrets), 1);
  writeFileSync(path.join(directory, 'trace.zip'), 'archive');
  assert.throws(() => assertResultsClean(directory, secrets), /recorded trace\.zip/u);
  rmSync(path.join(directory, 'trace.zip'));
  writeFileSync(path.join(directory, 'report.json'), JSON.stringify({ env: url }));
  assert.throws(() => assertResultsClean(directory, secrets), /reached report\.json/u);
});
