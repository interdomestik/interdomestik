import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCodeLoginProofInvocation } from './code-login-proof-invocation.mjs';

test('only the existing gate invocations can run as the synthetic open regression', () => {
  for (const [command, projects, needsStateSetup] of [
    [['node', 'scripts/run-e2e-lane.mjs', 'pr-ks'], ['gate-ks-sq']],
    [['node', 'scripts/run-e2e-lane.mjs', 'pr-mk-contract'], ['gate-mk-contract']],
    [
      ['pnpm', 'e2e:gate'],
      ['gate-ks-sq', 'gate-mk-mk'],
    ],
    [
      ['pnpm', 'e2e:gate:pr'],
      ['gate-ks-sq', 'gate-mk-contract'],
    ],
    [
      ['pnpm', '--filter', '@interdomestik/web', 'run', 'e2e:gate'],
      ['gate-ks-sq', 'gate-mk-mk'],
      true,
    ],
  ]) {
    assert.deepEqual(parseCodeLoginProofInvocation(['--open-regression', '--', ...command]), {
      mode: 'open-regression',
      command,
      projects,
      ...(needsStateSetup && { needsStateSetup: true }),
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
