import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { childExit, runTools } from './run.mjs';

// Silent: whoever reads this file's result must not find the summary of a deliberately red inner run.
const quietly = (files, root) => runTools(files, root, 'ignore');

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
  assert.equal(quietly([green], root), 0);
  for (const files of [[], [red], [green, red], [empty], [killer]])
    assert.notEqual(quietly(files, root), 0, files.join(' '));
});

test('a .mjs test and its subject share one module, and a .ts test still runs', t => {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'test-lanes-loader-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, 'state.mjs'), 'export const state = { read: 0 };\n');
  const file = (name, body) => {
    writeFileSync(join(root, name), body);
    return name;
  };
  const shared = file(
    'shared.test.mjs',
    `import { createRequire } from 'node:module';
import { test } from 'node:test';
import { state } from './state.mjs';
test('one instance', () => {
  if (createRequire(import.meta.url)('./state.mjs').state !== state) throw new Error('two');
});
`
  );
  const typed = body =>
    `import { test } from 'node:test';\nenum E { A }\ntest('typed', () => { ${body} });\n`;
  const green = file('green.test.ts', typed('if (E.A !== 0) throw new Error("enum");'));
  const red = file('red.test.ts', typed("throw new Error('red');"));
  assert.equal(quietly([shared, green], root), 0);
  assert.notEqual(quietly([shared, red], root), 0);
});
