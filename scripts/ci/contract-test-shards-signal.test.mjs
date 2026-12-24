import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { scanGroupPs } from './contract-test-scratch.mjs';
import { fixtureRoot, minimalSuite } from './contract-test-shards.test-support.mjs';

const runner = new URL('./contract-test-shards.mjs', import.meta.url).href;
// Lives far longer than the test waits for the runner, so only a stopped shard lets the run end.
// It still ends by itself, so a broken runner cannot leave it behind for long.
const waiting = `import test from 'node:test';
test('waits', () => new Promise(resolve => setTimeout(resolve, 60_000)));
`;

// The process signals itself at a chosen point of its own run, so the order never depends on
// timing: while the shards are being selected, as soon as the first one has started, or from the
// last write of the shard output or of the summary.
const driver = `
  import childProcess from 'node:child_process';
  import fs from 'node:fs';
  import { syncBuiltinESMExports } from 'node:module';
  const { MODE, SIGNAL, WHEN, STARTED, ENDED } = process.env;
  const interrupt = () => {
    process.kill(process.pid, SIGNAL);
    // The signal may land on another thread: give it time to be queued.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  };
  const spawn = childProcess.spawn;
  let starts = 0;
  childProcess.spawn = (...args) => {
    const child = spawn(...args);
    fs.appendFileSync(STARTED, child.pid + '\\n');
    child.on('exit', (code, signal) => fs.appendFileSync(ENDED, (signal ?? code) + '\\n'));
    if (++starts === 1 && WHEN === 'after-first') interrupt();
    return child;
  };
  syncBuiltinESMExports();
  const { main, runParallel } = await import(${JSON.stringify(runner)});
  let selected = 0;
  const select = files => {
    if (++selected === 1 && WHEN === 'before-first') interrupt();
    return files;
  };
  let outputs = 0;
  const write = text => {
    process.stdout.write(text);
    if (text.startsWith('--- shard ') && ++outputs === starts && WHEN === 'last-output') interrupt();
    // The guard-trust shard that is listed last closes the summary.
    if (text.startsWith('contract shard resolver-state:') && WHEN === 'last-summary') interrupt();
  };
  process.exitCode =
    MODE === 'parallel'
      ? await runParallel({ root: process.cwd(), select, write })
      : await main(['z620'], process.cwd());
`;

// A group holding only zombies has ended. macOS answers its signal with EPERM and Linux accepts
// it, so the process state decides, from one `ps` snapshot. A failed `ps` counts as alive. Unlike
// a `/proc` walk, the snapshot is not disturbed by unrelated processes that exit meanwhile.
const alive = group => {
  try {
    process.kill(-group, 0);
  } catch (error) {
    if (error.code === 'ESRCH') return false;
  }
  const { live, incomplete } = scanGroupPs(group);
  return live || incomplete;
};

const killGroup = group => {
  try {
    process.kill(-group, 'SIGKILL');
  } catch (error) {
    if (error.code !== 'ESRCH' && error.code !== 'EPERM') throw error;
  }
};

const lines = file => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);

function interrupted(t, { mode, when, signal, suite }) {
  const root = fixtureRoot(t, minimalSuite(suite));
  const started = path.join(root, 'started');
  const ended = path.join(root, 'ended');
  fs.writeFileSync(started, '');
  fs.writeFileSync(ended, '');
  const env = {
    ...process.env,
    TMPDIR: root,
    MODE: mode,
    SIGNAL: signal,
    WHEN: when,
    STARTED: started,
    ENDED: ended,
  };
  delete env.NODE_TEST_CONTEXT;
  delete env.GITHUB_ACTIONS; // The driver reads the plain shard headings.
  // An outer supervisor, not a reused scratch: every shard gets its own process group.
  delete env.INTERDOMESTIK_CONTRACT_TMPDIR;
  const groups = () => lines(started).map(Number);
  try {
    return outcome(root, env, groups, ended);
  } finally {
    groups().filter(alive).forEach(killGroup);
  }
}

function outcome(root, env, groups, ended) {
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', driver], {
    cwd: root,
    env,
    encoding: 'utf8',
    timeout: 20_000,
    killSignal: 'SIGKILL', // The runner handles SIGTERM, so only this ends a run that hangs.
  });
  const report = result.stdout + result.stderr;
  assert.equal(result.error, undefined, `the run did not end by itself\n${report}`);
  assert.deepEqual([result.status, result.signal], [1, null], report);
  const stack = result.stderr
    .split('\n')
    .filter(line => /^\s/u.test(line) && line.trimStart().startsWith('at '));
  assert.deepEqual(stack, [], 'the runner or a shard threw');
  assert.deepEqual(groups().filter(alive), [], 'every started shard has ended');
  return { output: result.stdout, groups: groups(), ends: lines(ended) };
}

const posix = { skip: process.platform === 'win32', timeout: 40_000 };

for (const [when, signal] of [
  ['before-first', 'SIGTERM'],
  ['after-first', 'SIGTERM'],
  ['after-first', 'SIGINT'],
]) {
  test(`${signal} ${when} shard stops every shard of a parallel run`, posix, t => {
    const { output, groups, ends } = interrupted(t, {
      mode: 'parallel',
      when,
      signal,
      suite: {
        'scripts/check-modularity-guard.test.mjs': waiting,
        'scripts/ci/core-a.test.mjs': waiting,
      },
    });
    assert.equal(ends.length, groups.length, 'the runner saw every started shard end');
    for (const shard of ['core-a', 'core-b']) {
      assert.match(output, new RegExp(`contract shard ${shard}: FAIL`, 'u'));
    }
  });
}

test('SIGTERM after-first shard stops the shard of a serial run', posix, t => {
  const { groups, ends } = interrupted(t, {
    mode: 'serial',
    when: 'after-first',
    signal: 'SIGTERM',
    suite: { 'scripts/ci/z620-runner.test.mjs': waiting },
  });
  assert.equal(groups.length, 1);
  assert.equal(ends.length, 1);
  assert.notEqual(ends[0], '0', 'the shard was stopped, it did not pass');
});

for (const [when, signal] of [
  ['last-output', 'SIGTERM'],
  ['last-output', 'SIGINT'],
  ['last-summary', 'SIGTERM'],
  ['last-summary', 'SIGINT'],
]) {
  test(`${signal} from the ${when} write still gives exit 1`, posix, t => {
    const { output, groups, ends } = interrupted(t, { mode: 'parallel', when, signal });
    assert.deepEqual(
      ends,
      groups.map(() => '0')
    );
    assert.match(output, /contract shard resolver-state: pass;/u);
    assert.doesNotMatch(output, /: FAIL/u);
  });
}

test('a process group that holds only a zombie counts as ended', posix, async t => {
  // The parent never reaps: its child leads an own group, exits and stays a zombie.
  const parent = spawn(
    '/usr/bin/perl',
    ['-e', '$| = 1; my $p = fork; if (!$p) { setpgrp(0, 0); exit } print "$p\\n"; sleep 30'],
    { stdio: ['ignore', 'pipe', 'inherit'] }
  );
  t.after(() => parent.kill('SIGKILL'));
  const [text] = await once(parent.stdout, 'data');
  const group = Number(text);
  const state = () =>
    execFileSync('/bin/ps', ['-o', 'stat=', '-p', String(group)], { encoding: 'utf8' });
  while (!state().trim().startsWith('Z')) await delay(20);
  assert.equal(alive(group), false);
  assert.doesNotThrow(() => killGroup(group));
});
