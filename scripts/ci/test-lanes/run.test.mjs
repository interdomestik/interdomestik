import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { childExit, runTools } from './run.mjs';

test('only status zero passes: a killed child and one that never started are failures', () => {
  const node = code => childExit(process.execPath, ['-e', code], { stdio: 'ignore' });
  assert.equal(node(''), 0);
  assert.equal(node('process.exit(3)'), 3);
  for (const signal of ['SIGKILL', 'SIGTERM'])
    assert.notEqual(node(`process.kill(process.pid, '${signal}'); setTimeout(() => {}, 5000)`), 0);
  const slow = childExit(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
    stdio: 'ignore',
    timeout: 300,
  });
  assert.notEqual(slow, 0);
  assert.notEqual(childExit(join(tmpdir(), 'no-such-command'), [], { stdio: 'ignore' }), 0);
});

test('the tool lane fails when its test runner is killed, and on red or empty input', t => {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'test-lanes-run-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const file = (name, body) => {
    writeFileSync(join(root, name), `import { test } from 'node:test';\n${body}\n`);
    return name;
  };
  const green = file('green.test.mjs', "test('passes', () => {});");
  const red = file('red.test.mjs', "test('fails', () => { throw new Error('red'); });");
  const empty = file('empty.test.mjs', '');
  // The parent of a test file is the runner itself.
  const killer = file(
    'killer.test.mjs',
    "test('kills its runner', () => { process.kill(process.ppid, 'SIGKILL'); });"
  );
  // A runner that is itself a test's child would report to this process instead of running.
  const context = process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;
  t.after(() => {
    if (context !== undefined) process.env.NODE_TEST_CONTEXT = context;
  });
  assert.equal(runTools([green], root), 0);
  for (const files of [[], [red], [green, red], [empty], [killer]])
    assert.notEqual(runTools(files, root), 0, files.join(' '));
});
