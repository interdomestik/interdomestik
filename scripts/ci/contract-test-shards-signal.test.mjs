import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fixtureRoot, minimalSuite } from './contract-test-shards.test-support.mjs';

const runner = new URL('./contract-test-shards.mjs', import.meta.url).href;
// Ends by itself, so a runner that leaves a shard behind cannot leave it for long.
const waiting = `import test from 'node:test';
test('waits', () => new Promise(resolve => setTimeout(resolve, 10_000)));
`;

// The process signals itself at a chosen point of its own start-up, so the order never depends on
// timing: before the first shard starts, or as soon as the first one has started.
const driver = `
  import childProcess from 'node:child_process';
  import fs from 'node:fs';
  import { syncBuiltinESMExports } from 'node:module';
  const { MODE, SIGNAL, WHEN, STARTED } = process.env;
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
  process.exitCode =
    MODE === 'parallel'
      ? await runParallel({ root: process.cwd(), select })
      : await main(['z620'], process.cwd());
`;

const alive = group => {
  try {
    process.kill(-group, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
};

for (const [mode, when, signal, expected] of [
  ['parallel', 'before-first', 'SIGTERM', 0],
  ['parallel', 'after-first', 'SIGTERM', 1],
  ['parallel', 'after-first', 'SIGINT', 1],
  ['serial', 'after-first', 'SIGTERM', 1],
]) {
  test(
    `${signal} ${when} shard stops a ${mode} run with exit 1`,
    { skip: process.platform === 'win32', timeout: 30_000 },
    t => {
      const root = fixtureRoot(
        t,
        minimalSuite({
          'scripts/check-modularity-guard.test.mjs': waiting,
          'scripts/ci/core-a.test.mjs': waiting,
          'scripts/ci/z620-runner.test.mjs': waiting,
        })
      );
      const started = path.join(root, 'started');
      fs.writeFileSync(started, '');
      const env = {
        ...process.env,
        TMPDIR: root,
        MODE: mode,
        SIGNAL: signal,
        WHEN: when,
        STARTED: started,
      };
      delete env.NODE_TEST_CONTEXT;
      // An outer supervisor, not a reused scratch: every shard gets its own process group.
      delete env.INTERDOMESTIK_CONTRACT_TMPDIR;
      const groups = () => fs.readFileSync(started, 'utf8').split('\n').filter(Boolean).map(Number);
      try {
        const result = spawnSync(process.execPath, ['--input-type=module', '--eval', driver], {
          cwd: root,
          env,
          encoding: 'utf8',
          timeout: 20_000,
        });
        assert.deepEqual([result.status, result.signal], [1, null], result.stdout + result.stderr);
        assert.equal(groups().length, expected, 'no shard starts after the signal');
        assert.deepEqual(groups().filter(alive), [], 'every started shard is stopped');
      } finally {
        for (const group of groups().filter(alive)) process.kill(-group, 'SIGKILL');
      }
    }
  );
}
