import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import yaml from 'js-yaml';
import { officialArchive } from './db-access-required-compiler.mjs';
import {
  commit,
  git,
  removeTmp,
  rootDir,
  showAt,
  tmp as makeTmp,
  writeFile,
} from './db-access-required-git.mjs';
import { ADMISSION_FLOOR, KERNEL_ANCHOR } from './tenant-guard/manifest.mjs';
import { contractBash } from './verification-evidence/worker-profile.mjs';

// Adversarial coverage of the S2 org-required workflow: its production step text runs verbatim
// (bash) against a fixture origin whose protected main combines the committed application tree
// with the guard under test, with the pending source pin set to a fixture commit. Successor of the still
// applicable legacy workflow negatives: candidate substitution, CI deletion, compiler integrity,
// environment isolation, exact merge/ref/object identity, closure completeness and resolver data.

// Register before setup can throw. node:test scopes after() to the calling test.
export function tmp(label) {
  const dir = makeTmp(label);
  after(() => removeTmp(dir));
  return dir;
}

// The origin is shared across tests in this file.
after(() => removeTmp(fixture.origin));

export const REPO = 'interdomestik/interdomestik';
export const TS = '5.9.3';
const WORKFLOW = '.github/workflows/tenant-guard-s2-required.yml';
export const workflow = yaml.load(fs.readFileSync(path.join(rootDir, WORKFLOW), 'utf8'));
const protectedStep = definition =>
  definition.jobs['tenant-guard-s2'].steps.find(entry => entry.id === 'protected_tenant_guard');
export const step = protectedStep(workflow);
// The official TypeScript archive is provisioned on import (downloaded once, accepted only at the
// approved lock SRI). A missing or corrupted archive fails this suite instead of skipping it.
export const archive = officialArchive;
export const sri = file =>
  `sha512-${createHash('sha512').update(fs.readFileSync(file)).digest('base64')}`;
export const lockIntegrity =
  /^ {2}typescript@5\.9\.3:\n\s+resolution:\s*\{\s*integrity:\s*(sha512-[A-Za-z0-9+/=]+)/mu.exec(
    fs.readFileSync(path.join(rootDir, 'pnpm-lock.yaml'), 'utf8')
  )?.[1];
export const ready = fs.existsSync(archive) && lockIntegrity && sri(archive) === lockIntegrity;
assert.ok(ready, `needs the verified TypeScript ${TS} archive at ${archive}`);
export const skip = false;

// Main before the rate-book schema and its call-site admission landed. This revision includes
// the schema transition guard and descends from the kernel anchor and the trusted comparator.
export const HISTORICAL_SCHEMA_BASE = '2fc9812046d2505b8db02b004c506ccee453f9a6';
export const HISTORICAL_RATE_BOOK_BASE = '53d89b6d2';
export const HISTORICAL_RATE_BOOK_SOURCE = '63fe8633c211c00ac264a5af274998951a47548b';
// Protected main: the repository's committed tree (HEAD) with the guard under test, as a child of
// the settled kernel anchor. Historical bases are also reachable from this ref.
// Mutable fixture state lives on one shared object; `fixture.main` is the protected main commit.
export const fixture = { origin: null, main: null, variants: 0, pulls: 0 };
export function fixtureOrigin() {
  if (fixture.origin) return fixture.origin;
  const origin = makeTmp('s2-origin');
  fixture.origin = origin;
  git(origin, 'init', '-q', '-b', 'main');
  const common = git(rootDir, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  fs.writeFileSync(
    path.join(origin, '.git/objects/info/alternates'),
    `${path.join(common, 'objects')}\n`
  );
  git(origin, 'read-tree', git(rootDir, 'rev-parse', 'HEAD^{tree}'));
  git(
    origin,
    `--work-tree=${rootDir}`,
    'add',
    '-A',
    '--',
    'scripts/ci/tenant-guard.mjs',
    'scripts/ci/tenant-guard'
  );
  const tree = git(origin, 'write-tree');
  fixture.main = git(
    origin,
    'commit-tree',
    tree,
    '-p',
    KERNEL_ANCHOR.commit,
    '-m',
    'protected main snapshot'
  );
  git(origin, 'update-ref', 'refs/heads/main', fixture.main);
  git(origin, 'update-ref', 'refs/heads/historical-rate-book-source', HISTORICAL_RATE_BOOK_SOURCE);
  git(origin, 'reset', '-q', '--hard', 'main');
  return origin;
}

// An approved-source variant on its own origin branch (reachable, as an authority branch is).
export function sourceVariant(files, { reachable = true } = {}) {
  const repo = fixtureOrigin();
  fixture.variants += 1;
  const variant = fixture.variants;
  git(repo, 'checkout', '-q', '-b', `authority-${variant}`, 'main');
  for (const [file, content] of Object.entries(files)) writeFile(repo, file, content);
  const sha = commit(repo, `source variant ${variant}`);
  git(repo, 'checkout', '-q', 'main');
  if (!reachable) git(repo, 'branch', '-q', '-D', `authority-${variant}`);
  return sha;
}

export function openPullRequest(
  mutate = () => {},
  { base = 'main', force = [], prior = null } = {}
) {
  const repo = fixtureOrigin();
  fixture.pulls += 1;
  const pull = fixture.pulls;
  if (prior) {
    git(repo, 'checkout', '-q', '-b', `protected-${pull}`, base);
    prior(repo);
    base = commit(repo, `protected base ${pull}`);
  }
  git(repo, 'checkout', '-q', '-b', `candidate-${pull}`, base);
  mutate(repo);
  if (force.length) git(repo, 'add', '-f', '--', ...force);
  const head = commit(repo, `candidate ${pull}`);
  git(repo, 'checkout', '-q', 'main');
  const baseSha = git(repo, 'rev-parse', `${base}^{commit}`);
  const ws = tmp('s2-ws');
  git(ws, 'clone', '-q', '--shared', repo, '.');
  if (prior) git(ws, 'update-ref', 'refs/remotes/origin/main', baseSha);
  git(ws, 'checkout', '-q', '--detach', baseSha);
  git(ws, 'merge', '-q', '--no-ff', '--no-edit', '-m', `Merge ${head} into ${baseSha}`, head);
  const merge = git(ws, 'rev-parse', 'HEAD');
  return {
    ws,
    base: baseSha,
    head,
    merge,
    event: {
      EVENT_NAME: 'pull_request',
      EVENT_REPO: REPO,
      EVENT_REF: 'refs/pull/1950/merge',
      EVENT_SHA: merge,
      PR_NUMBER: '1950',
      PR_BASE_REPO: REPO,
      PR_BASE_REF: 'main',
      PR_BASE_SHA: baseSha,
      PR_HEAD_SHA: head,
      DEFAULT_BRANCH: 'main',
      TS_EXPECTED_VERSION: TS,
    },
  };
}

export function route(
  pr,
  {
    source = fixture.main,
    sourceTree = null,
    anchorTree = null,
    historical = false,
    overrides = {},
    extraEnv = {},
  } = {}
) {
  const tree = sourceTree ?? git(fixtureOrigin(), 'rev-parse', `${source}^{tree}`);
  const COMMIT_PIN = /^source_commit='[0-9a-f]{40}'$/mu;
  const TREE_PIN = /^source_tree='[0-9a-f]{40}'$/mu;
  const ANCHOR_COMMIT_PIN = /^anchor_commit='[0-9a-f]{40}'$/mu;
  const ANCHOR_TREE_PIN = /^anchor_tree='[0-9a-f]{40}'$/mu;
  const run = historical
    ? protectedStep(yaml.load(showAt('2371193d4', WORKFLOW).toString('utf8'))).run
    : step.run;
  const anchor = historical ? ADMISSION_FLOOR : KERNEL_ANCHOR;
  assert.match(run, COMMIT_PIN, 'the source commit pin line must exist');
  assert.match(run, TREE_PIN, 'the source tree pin line must exist');
  assert.match(run, ANCHOR_TREE_PIN, 'the anchor tree pin line must exist');
  assert.equal(ANCHOR_COMMIT_PIN.exec(run)?.[0], `anchor_commit='${anchor.commit}'`);
  assert.equal(ANCHOR_TREE_PIN.exec(run)?.[0], `anchor_tree='${anchor.tree}'`);
  if (anchorTree !== null) assert.match(anchorTree, /^[0-9a-f]{40}$/u);
  let script = run
    .replace(COMMIT_PIN, `source_commit='${source}'`)
    .replace(TREE_PIN, `source_tree='${tree}'`);
  if (anchorTree !== null) script = script.replace(ANCHOR_TREE_PIN, `anchor_tree='${anchorTree}'`);
  const env = {
    PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`,
    GITHUB_WORKSPACE: pr.ws,
    RUNNER_TEMP: tmp('s2-runner-temp'),
    DB_GUARD_FIXTURE_TYPESCRIPT_TGZ: archive,
    ...pr.event,
    ...overrides,
    ...extraEnv,
  };
  for (const key of Object.keys(env)) if (env[key] === undefined) delete env[key];
  const result = spawnSync(contractBash(), ['--noprofile', '--norc', '-c', script], {
    cwd: pr.ws,
    env,
    encoding: 'utf8',
    timeout: 600000,
  });
  const name = fs
    .readdirSync(env.RUNNER_TEMP)
    .find(entry => entry.startsWith('db-guard-protected.'));
  const work = name && path.join(env.RUNNER_TEMP, name);
  const reportFile = work && path.join(work, 'out/report.json');
  let report = null;
  try {
    report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
  } catch {
    report = null;
  }
  return { ...result, work, report, source };
}

export const reportIdentity = [
  'const args = process.argv.slice(2);',
  'const arg = name => args[args.indexOf(name) + 1];',
  'const identity = Object.fromEntries(["merge", "base", "anchor"].map(role => [role, {',
  '  commit: arg(`--${role}-commit`), tree: arg(`--${role}-tree`),',
  '}]));',
  'const schemaAdmission = { version: 2, ok: true };',
];

export function assertFailed(result, reason) {
  assert.equal(result.status, 1, `${result.stderr}\n${result.stdout}`);
  assert.match(result.stderr, reason);
  assert.doesNotMatch(result.stdout, /Protected tenant guard S2 passed/u);
}

export const ATTACK = 'apps/web/src/lib/s2-attack.ts';
export const adminRead = specifier => [
  `import { dbAdmin } from '${specifier}';`,
  'export const read = () => dbAdmin.select();',
];
