import assert from 'node:assert/strict';
import test from 'node:test';
import { proveHostedUnitFiles } from './m4-hosted-unit-evidence.mjs';

const started_at = '2026-12-07T08:00:39Z';
const completed_at = '2026-12-07T08:00:55Z';
const step = {
  name: 'Coverage Gate',
  number: 5,
  started_at,
  completed_at,
  status: 'completed',
  conclusion: 'success',
};
const baseLog = [
  '2026-12-07T08:00:39.241Z ##[group]Run pnpm coverage:gate',
  '2026-12-07T08:00:40.298Z [36m RUN  v4.1.11 /home/runner/work/interdomestik/interdomestik/apps/web[39m',
  '2026-12-07T08:00:41.000Z  [32m✓[39m src/features/intake/form.test.tsx (2 tests) 118ms',
  '2026-12-07T08:00:44.000Z Scope: 18 of 26 workspace projects',
  '2026-12-07T08:00:45.255Z packages/domain-claims test:unit:  RUN  v4.1.11 /home/runner/work/interdomestik/interdomestik/packages/domain-claims',
  '2026-12-07T08:00:48.000Z packages/domain-claims test:unit:  ✓ src/staff-claims/shift.test.ts (1 test) 93ms',
  '2026-12-07T08:00:55.470Z ##[group]Run pnpm test:release-gate',
  '2026-12-07T08:00:56.000Z packages/domain-claims test:unit:  ✓ src/staff-claims/late.test.ts (1 test) 93ms',
];
const [web, domain] = [
  { path: 'apps/web/src/features/intake/form.test.tsx', blob: 'a'.repeat(40) },
  { path: 'packages/domain-claims/src/staff-claims/shift.test.ts', blob: 'b'.repeat(40) },
];
const staticUnit =
  "import { expect, it } from 'vitest'; function unit() { return 1; } it('returns a value', () => expect(unit()).toBe(1));";
const prove = (log = baseLog, files = [web, domain], source = staticUnit, coverage = step) =>
  proveHostedUnitFiles(files, coverage, log.join('\n'), () => source);

test('proves a successful Vitest file with the exact project, file and case count', () => {
  assert.deepEqual(prove(), [
    { ...web, tests: 2 },
    { ...domain, tests: 1 },
  ]);
});

test('refuses missing, skipped, ambiguous, wrong-project or out-of-step file evidence', () => {
  for (const log of [
    [],
    baseLog.slice(1),
    [...baseLog.slice(0, 5), ...baseLog.slice(6)],
    [
      ...baseLog.slice(0, 5),
      baseLog[5].replace('1 test', '2 tests | 1 skipped'),
      ...baseLog.slice(6),
    ],
    [...baseLog.slice(0, 6), baseLog[5].replace(' ✓ ', ' ↓ '), ...baseLog.slice(6)],
    [
      ...baseLog.slice(0, 5),
      baseLog[5].replace('domain-claims', 'domain-leads'),
      ...baseLog.slice(6),
    ],
    [...baseLog.slice(0, 6), baseLog[5], ...baseLog.slice(6)],
    [...baseLog.slice(0, 6), baseLog[5].replace('08:00:48', '98:00:48'), ...baseLog.slice(6)],
    [baseLog[0], baseLog[0], ...baseLog.slice(1)],
    [...baseLog.slice(0, 4), baseLog[3], ...baseLog.slice(4)],
    [...baseLog.slice(0, 3), ...baseLog.slice(4)],
  ]) {
    assert.throws(() => prove(log), /Coverage Gate/u);
  }
  assert.throws(
    () =>
      prove(baseLog, [{ ...domain, path: 'packages/domain-claims/src/staff-claims/late.test.ts' }]),
    /Coverage Gate/u
  );
  assert.throws(
    () => prove(baseLog, [domain], staticUnit, { ...step, conclusion: 'skipped' }),
    /Coverage Gate/u
  );
  assert.throws(
    () => prove(baseLog, [domain], staticUnit, { ...step, started_at: 'invalid' }),
    /Coverage Gate/u
  );
});

test('distinguishes a result from candidate-shaped text printed by a test', () => {
  const header =
    '2026-12-07T08:00:47.000Z packages/domain-claims test:unit: stderr | src/other.test.ts';
  const blank = '2026-12-07T08:00:47.500Z packages/domain-claims test:unit:';
  assert.throws(
    () => prove([...baseLog.slice(0, 5), header, ...baseLog.slice(5)]),
    /result after ambiguous Vitest test output/u
  );
  assert.throws(
    () => prove([...baseLog.slice(0, 5), header, blank, ...baseLog.slice(5)]),
    /result after ambiguous Vitest test output/u
  );
  assert.equal(prove([...baseLog.slice(0, 6), header, blank, ...baseLog.slice(6)])[1].tests, 1);
});

test('requires full for direct ambient environment, dynamic evaluation and case selection', () => {
  for (const addition of [
    'const selected = process.env.CI;',
    "void import('dotenv/config');",
    "import { platform } from 'os'; void platform();",
    "import { readFile } from 'fs/promises'; void readFile;",
    "import { constants } from 'node:os'; void constants;",
    'const unstable = import.meta.env.CI;',
    "const value = globalThis['process'];",
    'const result = Reflect.get(global, "process");',
    'const p = pr\\u006fcess;',
    'const p = Function("return process")();',
    'test.skipIf(flag)("ambient", () => "body");',
    'console.log("fake result");',
  ]) {
    assert.throws(() => prove(baseLog, [domain], `${staticUnit}\n${addition}`), /environment/u);
  }
});
