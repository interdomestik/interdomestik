import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';
import { fixtureEnvironment, scratch } from './db-lanes/inventory-fixture.mjs';
import { readExclusions, repoRoot } from './db-lanes/inventory.mjs';
import { pg17StagingLane } from './db-lanes/pg17-staging-lane.mjs';

const job = 'pg17-staging-fresh';
const suites = [
  'packages/database/test/pg17/staging-fresh-release.test.ts',
  'packages/database/test/pg17/staging-reset-transaction.test.ts',
];
const runner = 'scripts/ci/staging-pg17-proof.sh';
const read = file => readFileSync(join(repoRoot, file), 'utf8');
const workflow = () => yaml.load(read('.github/workflows/ci.yml'));

test('the PG17 suite enters inventory only through the required audit dependency', () => {
  assert.match(
    read(runner),
    /postgres:17\.12@sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7/u
  );
  assert.deepEqual(pg17StagingLane(workflow(), read), [
    { name: 'audit/pg17-staging-fresh', files: suites },
  ]);
  assert.ok(
    readExclusions(join(repoRoot, 'scripts/ci/db-lanes/exclusions.json')).every(
      ({ file }) => !suites.includes(file)
    )
  );
  for (const change of [
    ci => ci.jobs.audit.needs.pop(),
    ci => {
      ci.jobs.audit.steps.find(step => step.name === 'Require PostgreSQL 17.12 qualification').if =
        false;
    },
    ci => {
      ci.jobs[job]['continue-on-error'] = true;
    },
    ci => {
      ci.jobs[job].env.REQUIRE_STAGING_PG17_FRESH_RELEASE = '0';
    },
  ]) {
    const ci = workflow();
    change(ci);
    assert.deepEqual(pg17StagingLane(ci, read), []);
  }
  for (const corrupt of [
    source => source.replace('--test-concurrency=1', '--test-concurrency=2'),
    source => source.replace('postgres:17.12@sha256:', 'postgres:17@sha256:'),
  ]) {
    assert.deepEqual(
      pg17StagingLane(workflow(), file => corrupt(read(file))),
      []
    );
  }
});

const docker = `#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  run)
    [[ " $* " == *" --publish 127.0.0.1::5432 "* && " $* " == *" --platform linux/amd64 "* ]]
    touch "$STUB_DIR/alive"
    printf '%064d\\n' 0
    ;;
  port) printf '127.0.0.1:33333\\n' ;;
  exec)
    case "$*" in
      *'ALTER ROLE postgres NOREPLICATION'*) touch "$STUB_DIR/role-posture" ;;
      *'SHOW server_version_num') printf '%s\\n' "$STUB_VERSION" ;;
      *'FROM pg_database'*) printf '%s\\n' "$STUB_RESIDUE" ;;
      *'SELECT count(*) FROM pg_roles'*) printf '0\\n' ;;
    esac
    ;;
  rm) rm "$STUB_DIR/alive" ;;
  ps) if test -e "$STUB_DIR/alive"; then printf '%064d\\n' 0; fi ;;
  *) exit 97 ;;
esac
`;
const pnpm = `#!/usr/bin/env bash
set -euo pipefail
[[ $DATABASE_URL == postgresql://postgres:*@127.0.0.1:33333/postgres ]]
[[ $REQUIRE_STAGING_PG17_FRESH_RELEASE == 1 ]]
[[ -e $STUB_DIR/role-posture ]]
! printenv DATABASE_URL_RLS
touch "$STUB_DIR/proof"
printf '# tests 15\\n# pass %s\\n# fail 0\\n# cancelled 0\\n# skipped %s\\n# todo 0\\n' \\
  "$((15 - STUB_SKIPPED))" "$STUB_SKIPPED"
`;

test('the exact runner rejects a skip, wrong version, or residue and verifies disposal', t => {
  const dir = scratch(t);
  writeFileSync(join(dir, 'docker'), docker, { mode: 0o700 });
  writeFileSync(join(dir, 'pnpm'), pnpm, { mode: 0o700 });
  const githubSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' });
  const fixture = fixtureEnvironment({
    PATH: dir + delimiter + process.env.PATH,
    GITHUB_ACTIONS: 'true',
    RUNNER_OS: 'Linux',
    RUNNER_ARCH: 'X64',
    GITHUB_SHA: githubSha.trim(),
    REQUIRE_STAGING_PG17_FRESH_RELEASE: '1',
    DATABASE_URL: 'untrusted-fixture-dsn',
    DATABASE_URL_RLS: 'untrusted-fixture-dsn',
    STUB_DIR: dir,
    STUB_VERSION: '170012',
    STUB_RESIDUE: '0',
    STUB_SKIPPED: '0',
  });
  const run = overrides =>
    spawnSync('bash', [runner], {
      cwd: repoRoot,
      env: { ...fixture, ...overrides },
      encoding: 'utf8',
    });
  assert.equal(run({ GITHUB_SHA: 'wrong-head' }).status, 1);
  assert.equal(run({ RUNNER_ARCH: 'ARM64' }).status, 1);
  assert.ok(!existsSync(join(dir, 'proof')));
  assert.equal(run({ STUB_VERSION: '170013' }).status, 1);
  assert.ok(!existsSync(join(dir, 'alive')));
  assert.ok(!existsSync(join(dir, 'proof')));
  for (const [override, status] of [
    [{ STUB_SKIPPED: '1' }, 1],
    [{ STUB_RESIDUE: '1' }, 1],
    [{}, 0],
  ]) {
    const result = run(override);
    assert.equal(result.status, status, result.stderr || result.stdout);
    assert.match(result.stdout, /PG17 fixture disposal: verified\./u);
    assert.ok(!existsSync(join(dir, 'alive')));
  }
});
