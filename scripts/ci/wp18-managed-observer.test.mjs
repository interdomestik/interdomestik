// How the managed WP-18 harness watches the app that Playwright starts: which process it reads, when
// a reading counts, and that neither a missing process nor a missing marker passes.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { require as load } from 'tsx/cjs/api';

const { childProcessText } = load(
  '../../apps/web/e2e/gate/wp18-harness-attestation.ts',
  import.meta.url
);
const { describeSightings, observeRunner, serverReady } = load(
  '../../apps/web/e2e/gate/wp18-harness-run.ts',
  import.meta.url
);

function pidFileOf(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'wp18-pid-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return path.join(directory, 'pid');
}
const runnerFor = ms => spawn(process.execPath, ['-e', `setTimeout(() => process.exit(3), ${ms})`]);

test('the process reader accepts only a positive decimal PID', () => {
  for (const pid of ['1/../self', '', '-1', '1 2', '1\n', '0', '1e2', '9007199254740992']) {
    assert.throws(() => childProcessText(pid), /invalid process identifier/u, JSON.stringify(pid));
  }
});

test('the process reader reads a live PID', () => {
  assert.match(childProcessText(String(process.pid)), /wp18-managed-observer\.test\.mjs/u);
});

test('the readiness probe refuses a foreign host, another protocol or user information before fetch', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => Promise.resolve({ ok: true }));
  const { signal } = new AbortController();
  for (const address of [
    'http://example.test:3000/robots.txt',
    'https://localhost:3000/robots.txt',
    'http://someone@localhost:3000/robots.txt',
    'http://@localhost:3000/robots.txt',
    'http://localhost:0/robots.txt',
  ]) {
    await assert.rejects(serverReady(address, signal), /invalid harness readiness URL/u);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('the readiness probe retries on loopback without following redirects and stops on abort', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve({ ok: fetch.mock.callCount() > 0 })
  );
  const controller = new AbortController();
  const { signal } = controller;
  for (const host of ['127.0.0.1', 'localhost', 'ks.localhost']) {
    const address = `http://${host}:3000/robots.txt`;
    const before = fetch.mock.callCount();
    await serverReady(address, signal);
    const requests = fetch.mock.calls.slice(before).map(({ arguments: args }) => args);
    const expected = [address, { signal, redirect: 'manual' }];
    assert.deepEqual(requests, before ? [expected] : [expected, expected]);
  }
  controller.abort();
  await serverReady('http://localhost:3000/robots.txt', signal);
  assert.equal(fetch.mock.callCount(), 4);
});

test('an app that ended before its inspection fails the awaited run, and cleanup follows', async t => {
  const pidFile = pidFileOf(t);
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
      return await observeRunner(runner, pidFile);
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
  const pidFile = pidFileOf(t);
  writeFileSync(pidFile, '');
  const app = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'wp18-live-app']);
  t.after(() => app.kill('SIGKILL'));
  setTimeout(() => writeFileSync(pidFile, String(app.pid)), 100);
  const seen = await observeRunner(runnerFor(1500), pidFile);
  assert.equal(seen.code, 3);
  assert.match(seen.app, /wp18-live-app/u);
  await assert.rejects(observeRunner(spawn(path.join(tmpdir(), 'wp18-absent')), pidFile), {
    code: 'ENOENT',
  });
});

// Next names its process when the server starts. From then on macOS shows neither the arguments nor
// the environment of that process, so only a reading from before counts.
const renamed = (t, after, env) => {
  const app = spawn(
    process.execPath,
    [
      '-e',
      `setTimeout(() => { process.title = 'renamed'; }, ${after}); setInterval(() => {}, 1000)`,
    ],
    { env: { PATH: process.env.PATH, ...env } }
  );
  t.after(() => app.kill('SIGKILL'));
  return app;
};
const MARKERS = ['wp18-marker-one', 'wp18-marker-two'];
const environment = { WP18_ONE: MARKERS[0], WP18_TWO: MARKERS[1] };

test('an app is read before it renames itself, and the later loss is recorded', async t => {
  const pidFile = pidFileOf(t);
  const app = renamed(t, 120, environment);
  writeFileSync(pidFile, String(app.pid));
  const seen = await observeRunner(runnerFor(1500), pidFile, {
    markers: MARKERS,
    ready: () => sleep(800),
  });
  for (const marker of MARKERS) assert.ok(seen.app.includes(marker));
  assert.deepEqual(
    seen.sightings.map(({ at, available }) => [at, available]),
    [
      ['first', true],
      ['ready', true],
    ]
  );
  assert.deepEqual(seen.sightings[0].markers, [true, true]);
  // Linux keeps the environment readable. The first reading decides on both.
  if (process.platform === 'darwin') assert.deepEqual(seen.sightings[1].markers, [false, false]);
});

test('a reading without every marker is no observation, and the report names no value', async t => {
  const pidFile = pidFileOf(t);
  const app = renamed(t, 60_000, { WP18_ONE: MARKERS[0] });
  writeFileSync(pidFile, String(app.pid));
  const seen = await observeRunner(runnerFor(1000), pidFile, {
    markers: MARKERS,
    ready: () => sleep(400),
  });
  assert.equal(seen.app, '');
  assert.deepEqual(
    seen.sightings.map(({ markers }) => markers),
    [
      [true, false],
      [true, false],
    ]
  );
  const report = describeSightings(seen.sightings);
  assert.match(
    report,
    /^first after \d+ ms: read, markers yes no; ready after \d+ ms: read, markers yes no$/u
  );
  for (const marker of MARKERS) assert.ok(!report.includes(marker));
  assert.equal(describeSightings([]), 'the process was never seen');
});
