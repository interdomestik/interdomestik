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
    [...baseLog.slice(0, 4), ...baseLog.slice(5)],
    [
      ...baseLog.slice(0, 4),
      baseLog[4].replace('1 test', '2 tests | 1 skipped'),
      ...baseLog.slice(5),
    ],
    [...baseLog.slice(0, 4), baseLog[4].replace(' ✓ ', ' ↓ '), ...baseLog.slice(5)],
    [
      ...baseLog.slice(0, 4),
      baseLog[4].replace('domain-claims', 'domain-leads'),
      ...baseLog.slice(5),
    ],
    [...baseLog.slice(0, 5), baseLog[4], ...baseLog.slice(5)],
    [baseLog[0], baseLog[0], ...baseLog.slice(1)],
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

test('requires full for direct ambient environment, dynamic evaluation and case selection', () => {
  for (const addition of [
    'const selected = process.env.CI;',
    "void import('dotenv/config');",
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
