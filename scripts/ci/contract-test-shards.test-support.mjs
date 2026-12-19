import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RETIRED_LEGACY_TESTS } from './contract-test-shards.mjs';

export const GUARD_TRUST_FILES = [
  'scripts/ci/db-access-required-authority.test.mjs',
  'scripts/ci/db-access-required-candidate.test.mjs',
  'scripts/ci/db-access-required-merge.test.mjs',
  'scripts/ci/db-access-guard.test.mjs',
  'scripts/ci/db-access-git.test.mjs',
  'scripts/ci/tenant-guard-s2-workflow.isolation.test.mjs',
  'scripts/ci/tenant-guard-s2-workflow.test.mjs',
  'scripts/ci/tenant-guard.bundler-closure.test.mjs',
  'scripts/ci/tenant-guard.resolver-transitions.test.mjs',
  'scripts/ci/tenant-guard.resolver-trial.test.mjs',
];
export const RETIRED_FILES = [
  'scripts/ci/db-access-protected-bootstrap.test.mjs',
  'scripts/ci/db-access-protected-route.test.mjs',
  'scripts/ci/db-access-resolver-transition-ci.test.mjs',
];

export function fixtureRoot(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contract-shards-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [file, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), body);
  }
  return dir;
}

export const passing = "import test from 'node:test';\ntest('ok', () => {});\n";
export const failing =
  "import test from 'node:test';\ntest('broken', () => { throw new Error('x'); });\n";
export const coreCheck = 'scripts/ci/screen-contract-check.fixture.test.mjs';
// A legacy file keeping its active tests next to a retired one that would fail if it ran.
const withRetired = (file, body) =>
  Object.hasOwn(RETIRED_LEGACY_TESTS, file)
    ? [
        "import test from 'node:test';",
        "test('still active', () => {});",
        ...RETIRED_LEGACY_TESTS[file].map(
          name =>
            `test(\n  ${JSON.stringify(name)},\n  () => { throw new Error('retired ran'); }\n);`
        ),
        '',
      ].join('\n')
    : body;
export const minimalSuite = (overrides = {}) =>
  Object.fromEntries(
    [
      ...GUARD_TRUST_FILES,
      ...RETIRED_FILES,
      'scripts/ci/core-a.test.mjs',
      'scripts/check-modularity-guard.test.mjs',
    ]
      .map(file => [file, RETIRED_FILES.includes(file) ? failing : withRetired(file, passing)])
      .concat(Object.entries(overrides))
  );
