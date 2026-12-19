import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join, matchesGlob } from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';
import { fixtureEnvironment, scratch } from './db-lanes/inventory-fixture.mjs';
import { buildInventory, readExclusions, repoRoot } from './db-lanes/inventory.mjs';
import { pg17StagingLane } from './db-lanes/pg17-staging-lane.mjs';

const standalone = '.github/workflows/ci-pg17-staging.yml';
const verdict = '.github/actions/ci-audit-verdict/action.yml';
const suites = [
  'packages/database/test/pg17/staging-fresh-release.test.ts',
  'packages/database/test/pg17/staging-reset-transaction.test.ts',
];
const runner = 'scripts/ci/staging-pg17-proof.sh';
const recoveryRunner = 'scripts/ci/staging-pg17-runtime-recovery.sh';
const protectedTest = 'packages/database/test/pg17/a1-reset-protected.test.ts';
const protectedRunner = 'scripts/ci/staging-db-reset-pg17.sh';
const recoveryTest = 'packages/database/test/pg17/staging-runtime-recovery.test.ts';
const read = file => readFileSync(join(repoRoot, file), 'utf8');

test('PG17 suites enter inventory only through the standalone conditional workflow', () => {
  assert.match(
    read(runner),
    /postgres:17\.12@sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7/u
  );
  const expectedLanes = [{ name: 'conditional/pg17-staging-fresh', files: suites }];
  expectedLanes.push(
    {
      name: 'conditional/pg17-a1-reset',
      files: [
        'packages/database/test/pg17/a1-reset-disposable.test.ts',
        'packages/database/test/pg17/a1-reset-receipt.test.ts',
      ],
    },
    { name: 'conditional/pg17-staging-runtime-recovery', files: [recoveryTest] },
    { name: 'conditional/pg17-a1-protected', files: [protectedTest] }
  );
  assert.deepEqual(pg17StagingLane(read), expectedLanes);
  const files = expectedLanes.flatMap(lane => lane.files);
  assert.deepEqual(
    buildInventory(files, pg17StagingLane(read), []),
    expectedLanes.flatMap(({ name, files }) => files.map(file => ({ file, lanes: [name] })))
  );
  assert.throws(() => buildInventory(files, pg17StagingLane(file => file === protectedRunner ? '' : read(file)), []),
    { message: `Database tests with no CI lane: ${protectedTest}` });
  const dropRecovery = file => (file === recoveryRunner ? '' : read(file));
  assert.throws(() => buildInventory(files, pg17StagingLane(dropRecovery), []), {
    message: `Database tests with no CI lane: ${recoveryTest}, ${protectedTest}`,
  });
  assert.ok(!read('.github/workflows/ci.yml').includes(standalone));
  assert.doesNotMatch(read(verdict), /AUDIT_PG17_RESULT/u);
  assert.ok(
    readExclusions(join(repoRoot, 'scripts/ci/db-lanes/exclusions.json')).every(
      ({ file }) => !files.includes(file)
    )
  );
  const { paths } = yaml.load(read(standalone)).on.pull_request;
  for (const input of [
    'packages/database/src/admin-connection-preflight.ts',
    'packages/database/drizzle/0114_wp12_1_inbound_documents.sql',
    ...suites,
    recoveryTest,
    recoveryRunner,
    protectedTest,
    protectedRunner,
    '.github/workflows/staging-db-reset-readback.yml',
    'scripts/ci/runtime-attestation/a1-runtime-recovery.mjs',
    '.github/actions/setup/action.yml',
    '.github/workflows/staging-db-reset.yml',
    'scripts/ci/staging-db-reset.mjs',
    runner,
    'pnpm-lock.yaml',
    '.nvmrc',
  ]) {
    assert.ok(
      paths.some(pattern => matchesGlob(input, pattern)),
      input
    );
  }
  assert.ok(paths.every(pattern => !matchesGlob('apps/web/src/lib/membership.ts', pattern)));
});

test('withdraws conditional credit for unqualified input scope, checkout, or execution', () => {
  for (const [path, from, to] of [
    [runner, '--test-concurrency=1', '--test-concurrency=2'],
    [runner, 'postgres:17.12@sha256:', 'postgres:17@sha256:'],
    [standalone, "RELEASE: '1'", "RELEASE: '0'"],
    [standalone, 'timeout-minutes: 10', 'environment: staging'],
    [standalone, 'timeout-minutes: 10', 'continue-on-error: true'],
    [standalone, 'persist-credentials: false', 'persist-credentials: true'],
    [standalone, 'persist-credentials: false', 'persist-credentials: false, ref: main'],
    [standalone, "'packages/database/**'", "'packages/database/test/**'"],
    [standalone, '[main]', '[release]'],
    [standalone, "'17 3 * * *'", "'17 3 * * 1'"],
  ]) {
    const transform = file => (file === path ? read(file).replace(from, to) : read(file));
    assert.notEqual(transform(path), read(path), from);
    assert.deepEqual(pg17StagingLane(transform), [], from);
  }
});

test('absent historical inputs withdraw PG17 credit and malformed workflow YAML surfaces', () => {
  for (const missing of [standalone, runner]) {
    assert.deepEqual(
      pg17StagingLane(file => {
        if (file === missing) throw Object.assign(new Error('missing fixture'), { code: 'ENOENT' });
        return read(file);
      }),
      []
    );
  }
  assert.throws(() => pg17StagingLane(() => 'on: [unclosed'), { name: 'YAMLException' });
});

const docker = `#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  run)
    [[ " $* " == *" --publish 127.0.0.1::5432 "* && " $* " == *" --platform linux/amd64 "* ]] || exit 1
    [[ \${POSTGRES_PASSWORD:-} =~ ^[a-f0-9]{48}$ && " $* " == *" --env POSTGRES_PASSWORD "* ]] || exit 1
    for arg in "$@"; do
      case "$arg" in
        interdomestik.fixture_marker=*) marker=\${arg#*=} ;;
      esac
    done
    [[ \${marker:-} =~ ^[a-f0-9]{48}$ && $marker != "$POSTGRES_PASSWORD" ]] || exit 1
    printf '%s' "$marker" | openssl dgst -sha256 > "$STUB_DIR/server-marker-digest"
    touch "$STUB_DIR/alive"
    printf '%064d\\n' 0
    ;;
  port) printf '127.0.0.1:33333\\n' ;;
  exec) [[ " $* " == *" pg_isready "* ]] || exit 1 ;;
  rm) rm -f "$STUB_DIR/alive" "$STUB_DIR/role-posture" ;;
  ps) if test -e "$STUB_DIR/alive"; then printf '%064d\\n' 0; fi ;;
  *) exit 97 ;;
esac
`;
const pnpm = `#!/usr/bin/env bash
set -euo pipefail
[[ $DATABASE_URL =~ ^postgresql://postgres:[a-f0-9]{48}@127[.]0[.]0[.]1:33333/postgres$ ]] || exit 1
[[ $REQUIRE_STAGING_PG17_FRESH_RELEASE == 1 ]] || exit 1
for inherited in DATABASE_URL_RLS PGCHANNELBINDING SEED_TARGET_CONFIRM; do
  if printenv "$inherited" >/dev/null; then exit 1; fi
done
marker=\${INTERDOMESTIK_PG17_FIXTURE_MARKER:-}
[[ $marker =~ ^[a-f0-9]{48}$ ]] || exit 1
expected=$(cat "$STUB_DIR/server-marker-digest")
observed=$(printf '%s' "$marker" | openssl dgst -sha256)
[[ $observed == "$expected" ]] || exit 1
case " $* " in
  *' test/pg17/staging-pg17-container.fixture.ts prepare ')
    [[ $STUB_VERSION == 170012 && $STUB_PREEXISTING_ROLES == 0 ]] || exit 1
    touch "$STUB_DIR/role-posture"
    ;;
  *' test/pg17/staging-pg17-container.fixture.ts cleanup ')
    [[ -e $STUB_DIR/role-posture && $STUB_RESIDUE == 0 && $STUB_SAFE_WP12 == 3 &&
       $STUB_EXTRA_ROLES == 0 && $STUB_ROLE_DROP_RESIDUE == 0 ]] || exit 1
    ;;
  *' --test '*)
    [[ -e $STUB_DIR/role-posture ]] || exit 1
    touch "$STUB_DIR/proof"
    printf '# tests 15\\n# pass %s\\n# fail 0\\n# cancelled 0\\n# skipped %s\\n# todo 0\\n' \\
      "$((15 - STUB_SKIPPED))" "$STUB_SKIPPED"
    ;;
  *) exit 98 ;;
esac
`;

test('the exact runner rejects a skip, wrong version, or residue and verifies disposal', t => {
  const dir = scratch(t);
  writeFileSync(join(dir, 'docker'), docker, { mode: 0o700 });
  writeFileSync(join(dir, 'pnpm'), pnpm, { mode: 0o700 });
  const githubSha = execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  const fixture = fixtureEnvironment({
    PATH: [dir, '/usr/bin', '/bin'].join(delimiter),
    GITHUB_ACTIONS: 'true',
    RUNNER_OS: 'Linux',
    RUNNER_ARCH: 'X64',
    GITHUB_SHA: githubSha.trim(),
    REQUIRE_STAGING_PG17_FRESH_RELEASE: '1',
    DATABASE_URL: 'untrusted-fixture-dsn',
    DATABASE_URL_RLS: 'untrusted-fixture-dsn',
    PGCHANNELBINDING: 'untrusted-fixture-channel',
    SEED_TARGET_CONFIRM: 'untrusted-fixture-target',
    STUB_DIR: dir,
    STUB_VERSION: '170012',
    STUB_RESIDUE: '0',
    STUB_SAFE_WP12: '3',
    STUB_EXTRA_ROLES: '0',
    STUB_PREEXISTING_ROLES: '0',
    STUB_ROLE_DROP_RESIDUE: '0',
    STUB_SKIPPED: '0',
  });
  const run = overrides =>
    spawnSync('/bin/bash', [runner], {
      cwd: repoRoot,
      env: { ...fixture, ...overrides },
      encoding: 'utf8',
    });
  assert.equal(run({ GITHUB_SHA: 'wrong-head' }).status, 1);
  assert.equal(run({ RUNNER_ARCH: 'ARM64' }).status, 1);
  assert.ok(!existsSync(join(dir, 'proof')));
  const wrongVersion = run({ STUB_VERSION: '170013' });
  assert.equal(wrongVersion.status, 1, wrongVersion.stderr || wrongVersion.stdout);
  assert.equal(run({ STUB_PREEXISTING_ROLES: '1' }).status, 1);
  assert.ok(!existsSync(join(dir, 'alive')));
  assert.ok(!existsSync(join(dir, 'proof')));
  for (const [override, status] of [
    [{ STUB_SKIPPED: '1' }, 1],
    [{ STUB_RESIDUE: '1' }, 1],
    [{ STUB_SAFE_WP12: '2' }, 1],
    [{ STUB_EXTRA_ROLES: '1' }, 1],
    [{ STUB_ROLE_DROP_RESIDUE: '1' }, 1],
    [{}, 0],
  ]) {
    const result = run(override);
    assert.equal(result.status, status, result.stderr || result.stdout);
    assert.match(result.stdout, /PG17 fixture disposal: verified\./u);
    assert.ok(!existsSync(join(dir, 'alive')));
  }
});

test('recovery launcher proves checkout, guarded fixture, exact invocation, TAP and disposal', t => {
  const dir = scratch(t);
  const githubSha = execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).trim();
  writeFileSync(
    join(dir, 'docker'),
    docker
      .replace(
        '  run)\n',
        '  run)\n    [[ " $* " == *" POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 "* ]] || exit 1\n'
      )
      .replace("printf '127.0.0.1:33333\\n'", 'printf \'%s\\n\' "$STUB_ADDRESS"')
      .replace('rm) rm -f', 'rm) [[ $STUB_CASE != cleanup ]] || exit 1; rm -f'),
    { mode: 0o700 }
  );
  writeFileSync(
    join(dir, 'pnpm'),
    `#!/bin/bash
set -euo pipefail
[[ "$*" == '--filter @interdomestik/database exec tsx --test --test-concurrency=1 --test-reporter=tap test/pg17/staging-runtime-recovery.test.ts' ]]
[[ $DATABASE_URL =~ ^postgresql://a1_recovery_fixture:[a-f0-9]{48}@127[.]0[.]0[.]1:33333/postgres$ ]]
[[ $A1_PG17_RECOVERY_CHECKOUT_SHA == "$GITHUB_SHA" ]]
for inherited in DATABASE_URL_RLS PGCHANNELBINDING SEED_TARGET_CONFIRM; do
  if printenv "$inherited" >/dev/null; then exit 1; fi
done
[[ $(printf '%s' "$INTERDOMESTIK_PG17_FIXTURE_MARKER" | openssl dgst -sha256) == "$(cat "$STUB_DIR/server-marker-digest")" ]]
case $STUB_CASE in
  success|cleanup) pass=1; skip=0 ;;
  skip) pass=0; skip=1 ;;
  fail) exit 1 ;;
  empty) exit 0 ;;
  *) exit 2 ;;
esac
printf '# tests 1\\n# pass %s\\n# fail 0\\n# cancelled 0\\n# skipped %s\\n# todo 0\\n' "$pass" "$skip"
`,
    { mode: 0o700 }
  );
  const env = fixtureEnvironment({
    PATH: [dir, '/usr/bin', '/bin'].join(delimiter),
    GITHUB_ACTIONS: 'true',
    RUNNER_OS: 'Linux',
    RUNNER_ARCH: 'X64',
    GITHUB_SHA: githubSha,
    REQUIRE_STAGING_PG17_FRESH_RELEASE: '1',
    DATABASE_URL: 'inherited',
    DATABASE_URL_RLS: 'inherited',
    PGCHANNELBINDING: 'inherited',
    SEED_TARGET_CONFIRM: 'inherited',
    STUB_DIR: dir,
    STUB_CASE: 'success',
    STUB_ADDRESS: '127.0.0.1:33333',
  });
  for (const [overrides, status, disposal] of [
    [{ GITHUB_SHA: 'wrong' }, 1, false],
    [{ STUB_ADDRESS: '192.0.2.1:33333' }, 1, true],
    ...['skip', 'fail', 'empty'].map(name => [{ STUB_CASE: name }, 1, true]),
    [{}, 0, true],
    [{ STUB_CASE: 'cleanup' }, 1, false],
  ]) {
    const result = spawnSync('/bin/bash', [recoveryRunner], {
      cwd: repoRoot,
      env: { ...env, ...overrides },
      encoding: 'utf8',
    });
    assert.equal(result.status, status, result.stderr || result.stdout);
    assert.equal(result.stdout.includes('PG17 recovery fixture disposal: verified.'), disposal);
  }
});
