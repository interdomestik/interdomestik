import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { joinStages, stageLogger, treeRssKiB } from './parallel-verify-stages.mjs';
import { MANIFEST } from './verification-evidence/manifest.mjs';
import { HOST_ENV_KEYS } from './verify-machine-env.mjs';
import { harness, packageJson, trusted } from './verify-machine-harness.mjs';
import { runVerifyMachine } from './verify-machine.mjs';
import { checkDiscovery, checkReport, runSchedule } from './verify-parallel.mjs';

function temporary(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'parallel-gate-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

const serial = MANIFEST.map(([, , command]) => command);

function commandSpies(t) {
  const root = temporary(t);
  for (const executable of ['node', 'pnpm']) {
    writeFileSync(
      path.join(root, executable),
      `#!/bin/sh
if [ "$1" = pr:verify ]; then exec /bin/sh -c "$SERIAL"; fi
echo "${executable} $*"
if [ "$2" = verify-parallel ]; then exit "$FAIL"; fi
`,
      { mode: 0o700 }
    );
  }
  return {
    cwd: root,
    encoding: 'utf8',
    env: { PATH: root, SERIAL: packageJson.scripts['pr:verify'] },
  };
}

test('with VERIFY_PARALLEL unset pr:verify runs exactly the serial chain from main', t => {
  const options = commandSpies(t);
  assert.equal(options.env.SERIAL, serial.join(' && '));
  const result = spawnSync('/bin/sh', ['-c', options.env.SERIAL], options);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split('\n'), serial);
});

test('the Node entry branches only on 1 and never stamps a failed prototype', t => {
  const options = commandSpies(t);
  const entry = path.join(import.meta.dirname, 'verify-parallel.mjs');
  for (const flag of [undefined, '0', 'true', '1']) {
    for (const code of [0, 19]) {
      const result = spawnSync(process.execPath, [entry], {
        ...options,
        env: { ...options.env, VERIFY_PARALLEL: flag, FAIL: String(code) },
      });
      assert.equal(result.status, flag === '1' ? code : 0, result.stderr);
      assert.deepEqual(
        result.stdout.trim().split('\n'),
        flag === '1'
          ? [
              serial[0],
              'node scripts/run-e2e-lane.mjs verify-parallel',
              ...(code ? [] : [serial.at(-1)]),
            ]
          : serial
      );
    }
  }
});

test('prototype begin and stamp retain the shell-bound pre-check even with an M4 marker', t => {
  const h = harness({ marker: trusted(), env: { VERIFY_PARALLEL: '1' } });
  t.after(h.cleanup);
  assert.equal(runVerifyMachine(['begin', 'pr-verify'], h.deps), 1);
  assert.match(h.output.error.at(-1), /node scripts\/ci\/verify-parallel\.mjs/u);
  assert.deepEqual(h.files(), []);
  delete h.deps.env.npm_lifecycle_event;
  assert.equal(runVerifyMachine(['begin', 'pr-verify'], h.deps), 0);
  assert.equal(runVerifyMachine(['stamp', 'pr-verify'], h.deps), 0);
  assert.equal(h.readFinal().mode, 'PRE-CHECK');
  assert.equal(h.readFinal().result, 'passed');
  assert.doesNotMatch(h.output.log.join('\n'), /GATE-EVIDENCE/u);
});

test('real child failure keeps both streams and waits for the slower sibling', async t => {
  const root = temporary(t);
  const run = stageLogger(root);
  await assert.rejects(
    joinStages(
      () =>
        run('red', process.execPath, ['-e', "console.error('failure');process.exitCode=23"], {}),
      () => run('slow', process.execPath, ['-e', "setTimeout(()=>console.log('finished'),100)"], {})
    ),
    { exitCode: 23 }
  );
  const base = path.join(root, '.tmp', 'verify-parallel');
  const logs = path.join(base, readdirSync(base)[0]);
  assert.equal(readFileSync(path.join(logs, 'red.log'), 'utf8'), 'failure\n');
  assert.equal(readFileSync(path.join(logs, 'slow.log'), 'utf8'), 'finished\n');
  await assert.rejects(run('missing', path.join(root, 'missing-command'), [], {}), {
    code: 'ENOENT',
  });
});

function schedule(failure, changed = false) {
  const stages = [];
  const active = new Set();
  let reads = 0;
  const stage = async (name, command, args, env) => {
    stages.push({ name, command, args, env, concurrent: [...active] });
    active.add(name);
    // Keep RLS pending across lint, guards and the start of the build.
    for (let i = 0; i < (name === 'rls' ? 10 : 1); i++) await setImmediate();
    active.delete(name);
    if (failure === name) throw Object.assign(new Error(name), { exitCode: 17 });
  };
  const run = () =>
    runSchedule({
      full: true,
      base: {},
      stage,
      readStamp: () => (changed ? String(reads++) : 'same-build'),
      databases: { start() {}, check() {} },
      browser: async (phase, tenant, env, discovered) => {
        await stage(`${phase}-${tenant}`, 'playwright', [], env);
        if (phase === 'discover')
          return new Map([
            ['gate-ks-sq', 2],
            ['gate-mk-mk', 3],
          ]);
        if (phase === 'gate') assert.equal(discovered, tenant === 'ks' ? 2 : 3);
      },
    });
  return { run, stages, active };
}

test('all manifest checks run once, with RLS alone and the build overlapping coverage', async () => {
  const { run, stages } = schedule();
  await run();
  const byName = name => stages.find(stage => stage.name === name);
  for (const [, id, command] of MANIFEST.filter(([, , cmd]) => cmd.startsWith('pnpm '))) {
    const matches = stages.filter(stage => stage.name === id);
    assert.equal(matches.length, 1, id);
    assert.equal([matches[0].command, ...matches[0].args].join(' '), command);
  }
  assert.match(packageJson.scripts['db:rls:test:required'], /REQUIRE_RLS_POOL_OF_ONE=1/u);
  assert.match(packageJson.scripts['db:rls:test'], /domain-membership-billing test:rls/u);
  const billing = JSON.parse(
    readFileSync(
      new URL('../../packages/domain-membership-billing/package.json', import.meta.url),
      'utf8'
    )
  );
  assert.match(billing.scripts['test:rls'], /--no-file-parallelism/u);
  assert.equal(stages.filter(stage => stage.name === 'webpack').length, 1);
  assert.deepEqual(byName('webpack').concurrent, ['rls', 'coverage']);
  for (const job of stages.filter(item => item.concurrent.includes('rls'))) {
    assert.notEqual(job.env.DATABASE_URL, byName('rls').env.DATABASE_URL);
  }
  assert.equal(byName('webpack').env.NEXT_BUILD_CPUS, '2');
  assert.equal(byName('webpack').env.NEXT_PUBLIC_BILLING_TEST_MODE, '1');
  assert.equal(byName('coverage').env.NEXT_PUBLIC_BILLING_TEST_MODE, undefined);
  assert.equal(byName('rls').env.NEXT_PUBLIC_BILLING_TEST_MODE, undefined);
  assert.equal(byName('contracts').env.DATABASE_URL, byName('rls').env.DATABASE_URL);
  assert.equal(byName('coverage').env.VITEST_MAX_WORKERS, '2');
  assert.deepEqual(byName('prepare-ks').concurrent, []);
  assert.deepEqual(byName('state-ks').concurrent, []);
  assert.deepEqual(byName('discover-ks').concurrent, []);
  assert.deepEqual(byName('gate-ks').concurrent, []);
  assert.deepEqual(byName('gate-mk').concurrent, ['gate-ks']);
  assert.deepEqual(byName('smoke-ks').concurrent, []);
  assert.equal(stages.at(-1).name, 'smoke-ks');
  for (const tenant of ['ks', 'mk']) {
    const setup = byName('state-' + tenant).env;
    const gate = byName('gate-' + tenant).env;
    assert.equal(setup.PW_FAST_GATES, '0');
    assert.equal(gate.PW_FAST_GATES, '1');
    assert.equal(gate.VERIFY_PARALLEL, '1');
    assert.equal(setup.DATABASE_URL, gate.DATABASE_URL);
    assert.equal(gate.STANDALONE_AUTOREBUILD, 'false');
  }
});

test('only the browser lanes and their setup receive E2E host overrides', async () => {
  const { run, stages } = schedule();
  await run();

  assert.equal(stages.find(job => job.name === 'coverage').env.IDA_HOST, undefined);
  for (const { name, env } of stages.filter(job => job.command === 'pnpm')) {
    for (const key of [...HOST_ENV_KEYS, 'PLAYWRIGHT_BASE_URL']) {
      assert.equal(Object.hasOwn(env, key), false, `${name} must omit ${key}`);
    }
  }
  for (const { name, env } of stages.filter(job => job.command === 'playwright')) {
    const port = name.endsWith('-mk') ? 3311 : 3310;
    assert.equal(env.IDA_HOST, `ida.127.0.0.1.nip.io:${port}`, name);
    assert.equal(env.PLAYWRIGHT_BASE_URL, `http://127.0.0.1:${port}`, name);
  }
});

test('only browser servers share a fresh signing secret and both projects keep local CI semantics', async () => {
  async function capture() {
    const { run, stages } = schedule();
    await run();
    const servers = stages.filter(job => /^(state|gate|smoke)-/u.test(job.name));
    assert.equal(servers.length, 5);
    const secret = servers[0].env.BETTER_AUTH_SECRET;
    // Use boolean assertions so even a failed comparison cannot print a secret.
    assert.ok(typeof secret === 'string' && secret.length >= 32);
    for (const job of stages) {
      assert.ok(job.env.CI === undefined);
      assert.ok(job.env.BETTER_AUTH_SECRET === (servers.includes(job) ? secret : undefined));
    }
    return secret;
  }
  assert.ok((await capture()) !== (await capture()));
});

test('every failing stage bars success, both gates are reaped, smoke waits, and the build is immutable', async () => {
  const success = schedule();
  await success.run();
  for (const { name } of success.stages) {
    const { run, stages, active } = schedule(name);
    await assert.rejects(run(), { exitCode: 17, message: name });
    assert.equal(active.size, 0);
    assert.equal(
      stages.some(job => job.name === 'smoke-ks'),
      name === 'smoke-ks'
    );
    if (name.startsWith('gate-'))
      assert.equal(stages.filter(job => job.name.startsWith('gate-')).length, 2);
  }
  await assert.rejects(schedule(undefined, true).run(), /build changed/u);
});

test('a zero exit cannot substitute an empty, failed or wrong-project report', t => {
  const file = path.join(temporary(t), 'report.json');
  const project = 'gate-mk-mk';
  const report = {
    suites: [{ specs: [{ tests: [{ projectName: project }] }] }],
    stats: { expected: 1, unexpected: 0, skipped: 0, flaky: 0 },
    errors: [],
  };
  for (const data of [
    '',
    '{',
    '{}',
    JSON.stringify({ ...report, suites: [] }),
    JSON.stringify({ ...report, errors: [{}] }),
    JSON.stringify({ ...report, stats: { expected: 1, unexpected: 1 } }),
  ]) {
    writeFileSync(file, data);
    assert.throws(() => checkReport(file, project, 1));
  }
  writeFileSync(file, JSON.stringify(report));
  assert.throws(() => checkReport(file, 'gate-ks-sq', 1));
  checkReport(file, project, 1);
});

test('serial discovery requires both projects and counts nested tests including legitimate skips', t => {
  const file = path.join(temporary(t), 'report.json');
  const ks = 'gate-ks-sq';
  const mk = 'gate-mk-mk';
  const write = (names, expected = 0, skipped = names.length - expected) => {
    const specs = names.map(projectName => ({ tests: [{ projectName }] }));
    const suites = [{ specs: specs.slice(0, 1), suites: [{ specs: specs.slice(1) }] }];
    const stats = { expected, skipped, unexpected: 0, flaky: 0 };
    writeFileSync(file, JSON.stringify({ errors: [], suites, stats }));
  };
  assert.throws(() => checkDiscovery(file));
  for (const names of [[], [ks], [mk], [ks, mk, 'other']]) {
    write(names);
    assert.throws(() => checkDiscovery(file));
  }
  write([ks, mk, mk], 0, 4);
  assert.throws(() => checkDiscovery(file));
  write([ks, mk, mk]);
  const counts = checkDiscovery(file);
  assert.equal(counts.get(ks), 1);
  assert.equal(counts.get(mk), 2);
  write([mk, mk], 1);
  checkReport(file, mk, counts.get(mk));
  write([mk], 1);
  assert.throws(() => checkReport(file, mk, counts.get(mk)));
  write([mk], 1, 1);
  assert.throws(() => checkReport(file, mk, counts.get(mk)));
  write([ks, mk], 2);
  assert.throws(() => checkReport(file, mk, counts.get(mk)));
});

test('the memory sample includes descendants of this job only, regardless of process order', () => {
  const listing = '  8  7  500\n  2 1 900\n 7 3 100\n3 1 50\n4 3 40';
  assert.equal(treeRssKiB(listing, 3), 640);
  assert.throws(() => treeRssKiB('not a sample', 3));
});
