import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCodeLoginProofInvocation } from './code-login-proof-invocation.mjs';

test('only the existing gate invocations can run as the synthetic open regression', () => {
  for (const [command, ownsS5] of [
    [['node', 'scripts/run-e2e-lane.mjs', 'pr-ks'], true],
    [['node', 'scripts/run-e2e-lane.mjs', 'pr-mk-contract'], false],
    [['pnpm', 'e2e:gate'], true],
    [['pnpm', 'e2e:gate:pr'], true],
    [['pnpm', '--filter', '@interdomestik/web', 'run', 'e2e:gate'], true],
  ]) {
    assert.deepEqual(parseCodeLoginProofInvocation(['--open-regression', '--', ...command]), {
      mode: 'open-regression',
      command,
      ownsS5,
    });
  }
});

test('open regression refuses shell commands, arbitrary flags and non-gate lanes', () => {
  for (const command of [
    ['bash', '-c', 'true'],
    ['pnpm', 'e2e:gate', '--pass-with-no-tests'],
    ['pnpm', 'e2e:smoke'],
    ['node', 'scripts/run-e2e-lane.mjs', 'smoke'],
  ]) {
    assert.throws(
      () => parseCodeLoginProofInvocation(['--open-regression', '--', ...command]),
      /requires an approved E2E gate command/u
    );
  }
});

test('closed proof selects its own suites without taking a caller command or overrides', () => {
  assert.deepEqual(parseCodeLoginProofInvocation(['--closed-proof']), { mode: 'closed-proof' });
  for (const args of [
    ['--closed-proof', '--', 'pnpm', 'e2e:smoke'],
    ['--closed-proof', '--grep', '@never'],
    ['--open-regression', 'pnpm', 'e2e:gate'],
    ['--open'],
    [],
  ]) {
    assert.throws(
      () => parseCodeLoginProofInvocation(args),
      /Unsupported code-login proof invocation/u
    );
  }
});
