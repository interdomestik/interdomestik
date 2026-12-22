// Behaviour of the managed WP-18 harness that needs no server: which clusters it accepts, that its
// logins are removed on success and failure, and that its secret checks can fail.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs, { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net, { connect } from 'node:net';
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

const { assertCompleteRun, MANAGED_CASES, observeRunner, requestedProjects, withTestedHead } = load(
  `${GATE}wp18-harness-run.ts`,
  import.meta.url
);
const { serve } = load(`${GATE}wp18-harness-identity.ts`, import.meta.url);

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

test('an app that ended before its inspection fails the awaited run, and cleanup follows', async t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'wp18-pid-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const pidFile = path.join(directory, 'pid');
  // The launcher wrote the identifier of a child that is already gone.
  writeFileSync(pidFile, String(spawnSync(process.execPath, ['-e', '']).pid));
  const escaped = [];
  const record = error => escaped.push(error);
  process.on('uncaughtException', record);
  t.after(() => process.off('uncaughtException', record));
  const runner = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
  t.after(() => runner.kill('SIGKILL'));
  let cleaned = false;
  const run = async () => {
    try {
      return await observeRunner(runner, pidFile, 10);
    } finally {
      cleaned = true;
    }
  };
  await assert.rejects(run(), /ended before it was observed/u);
  assert.equal(cleaned, true);
  assert.equal(runner.signalCode, 'SIGTERM', 'cleanup must not start beside a live runner');
  assert.deepEqual(escaped, []);
});

test('a live app is read once its identifier is written, and a missing runner is a failure', async t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'wp18-pid-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const pidFile = path.join(directory, 'pid');
  writeFileSync(pidFile, '');
  const app = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'wp18-live-app']);
  t.after(() => app.kill('SIGKILL'));
  const runner = spawn(process.execPath, ['-e', 'setTimeout(() => process.exit(3), 1500)']);
  setTimeout(() => writeFileSync(pidFile, String(app.pid)), 100);
  const seen = await observeRunner(runner, pidFile, 10);
  assert.equal(seen.code, 3);
  assert.match(seen.app, /wp18-live-app/u);
  await assert.rejects(observeRunner(spawn(path.join(directory, 'absent')), pidFile, 10), {
    code: 'ENOENT',
  });
});

test('an observer socket that cannot be restricted fails the awaited setup and is closed', async t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'wp18-o-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const socket = path.join(directory, 'o');
  const answer = () => Promise.resolve({ done: true });
  const escaped = [];
  const record = error => escaped.push(error);
  process.on('uncaughtException', record);
  t.after(() => process.off('uncaughtException', record));
  // A listener that the failed setup leaves open must fail this test, not keep it running.
  const { createServer } = net;
  const opened = [];
  t.mock.method(net, 'createServer', (...options) => {
    opened.push(createServer(...options));
    return opened.at(-1);
  });
  t.after(() => opened.forEach(server => server.close()));
  const failure = Object.assign(new Error('chmod failed'), { code: 'ENOENT' });
  const chmod = t.mock.method(fs, 'chmodSync', () => {
    throw failure;
  });
  let cleaned = false;
  const setup = async () => {
    try {
      return await serve(socket, answer);
    } finally {
      cleaned = true;
    }
  };
  // Without the rejection the setup would wait for ever, so a timer decides.
  const waited = new Promise(resolve => setTimeout(resolve, 2_000, 'no answer').unref());
  const settled = await Promise.race([setup().catch(error => error), waited]);
  assert.equal(settled, failure);
  assert.equal(cleaned, true);
  assert.deepEqual(escaped, []);
  assert.deepEqual(
    opened.map(server => server.listening),
    [false]
  );
  chmod.mock.restore();

  // The same path serves again, for this user only.
  const server = await serve(socket, answer);
  assert.equal(fs.statSync(socket).mode & 0o777, 0o600);
  const reply = await new Promise((resolve, reject) => {
    const client = connect(socket, () => client.end('{}'));
    client.on('data', chunk => resolve(chunk.toString('utf8')));
    client.on('error', reject);
  });
  assert.equal(reply, '{"done":true}');
  // A later listener error must not end the process either.
  server.emit('error', new Error('accept failed'));
});

test('the evidence names the commit fixed at the start, and a moved checkout fails the run', async () => {
  const [a, b] = ['a'.repeat(40), 'b'.repeat(40)];
  let checkout = a;
  const seen = [];
  const run = move => head => {
    seen.push(head);
    checkout = move;
    return Promise.resolve({ stats: 1 });
  };
  const read = () => checkout;
  assert.deepEqual(await withTestedHead(read, run(a)), { stats: 1, head: a });
  await assert.rejects(withTestedHead(read, run(b)), /moved away from the tested commit/u);
  assert.deepEqual(seen, [a, a]);
  await assert.rejects(
    withTestedHead(() => '', run(a)),
    /commit under test is unknown/u
  );
  assert.equal(seen.length, 2, 'nothing may start without a known commit');
});

/** A Playwright JSON report in which every required case passed once in each project. */
function report(projects, titles = MANAGED_CASES) {
  const run = projectName => ({
    projectName,
    expectedStatus: 'passed',
    status: 'expected',
    results: [{ status: 'passed' }],
  });
  const specs = titles.map(title => ({ title, tests: projects.map(run) }));
  return { errors: [], suites: [{ specs: [], suites: [{ specs }] }] };
}

test('only a run with every case in every requested project is complete', () => {
  const both = requestedProjects(['e2e/gate/staff-member-import.spec.ts']);
  const [ks] = requestedProjects(['--project=gate-ks-sq']);
  assert.deepEqual(requestedProjects(['--project', 'gate-mk-mk']), ['gate-mk-mk']);
  assert.throws(() => requestedProjects(['--project=other']), /unknown project/u);
  assert.equal(assertCompleteRun(report(both), both).cases, MANAGED_CASES.length * 2);
  for (const removed of MANAGED_CASES)
    assert.throws(
      () =>
        assertCompleteRun(
          report(
            [ks],
            MANAGED_CASES.filter(title => title !== removed)
          ),
          [ks]
        ),
      /missing or repeated case/u
    );
  assert.throws(() => assertCompleteRun(report([ks]), both), /missing or repeated case gate-mk/u);
  assert.throws(() => assertCompleteRun(report([ks], [...MANAGED_CASES, 'new']), [ks]), /outside/u);
  for (const change of [
    { status: 'skipped', results: [{ status: 'skipped' }] },
    { status: 'flaky', results: [{ status: 'failed' }, { status: 'passed' }] },
    { expectedStatus: 'failed', results: [{ status: 'failed' }] },
    { results: [] },
  ]) {
    const changed = report([ks]);
    Object.assign(changed.suites[0].suites[0].specs[2].tests[0], change);
    assert.throws(() => assertCompleteRun(changed, [ks]), /did not pass/u);
  }
  assert.throws(
    () => assertCompleteRun({ ...report([ks]), errors: [{}] }, [ks]),
    /errors outside/u
  );
});

test('a decoded credential outside ASCII is found in the files and in the process text', t => {
  const url = 'postgresql://owner:p%C3%A4ss%22%C5%BE-%D0%BF-1@127.0.0.1:5432/postgres';
  const decoded = 'owner:päss"ž-п-1@127.0.0.1';
  const secrets = credentialForms(url);
  const directory = mkdtempSync(path.join(tmpdir(), 'wp18-results-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'report.json');
  for (const leak of [url, decoded, JSON.stringify({ env: decoded })]) {
    assert.throws(() => assertAbsent('the app process', leak, secrets), /reached the app/u);
    writeFileSync(file, leak);
    assert.throws(() => assertResultsClean(directory, secrets), /reached report\.json/u);
  }
  // Bytes that are no text around the secret do not hide it.
  const bytes = Buffer.concat([
    Buffer.from([0xff, 0xc3]),
    Buffer.from(decoded),
    Buffer.from([0xff]),
  ]);
  writeFileSync(file, bytes);
  assert.throws(() => assertResultsClean(directory, secrets), /reached report\.json/u);
  writeFileSync(file, 'owner:päss');
  assert.equal(assertResultsClean(directory, secrets), 1);
});
