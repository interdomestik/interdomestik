import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';
import { contractBash } from './verification-evidence/worker-profile.mjs';

const repositoryRoot = path.resolve(new URL('../../', import.meta.url).pathname);
const bootstrapParent = 'ba9da7ff8b13ceb1f1bc64864a40045ce4a79051';
const workflow = yaml.load(
  fs.readFileSync(path.join(repositoryRoot, '.github/workflows/cd.yml'), 'utf8')
);
const classifierTemplate = workflow.jobs.scope.steps.find(
  step => step.name === 'Classify deployment scope'
).run;
const git = (directory, ...args) =>
  execFileSync('/usr/bin/git', args, { cwd: directory, encoding: 'utf8' }).trim();

function commit(directory, pathspec, message) {
  git(directory, 'add', pathspec);
  git(directory, 'commit', '-m', message);
  return git(directory, 'rev-parse', 'HEAD');
}

function writeFixtureFile(directory, relativePath, contents) {
  const target = path.join(directory, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}

function writeFixtureGuard(directory, marker) {
  fs.mkdirSync(path.join(directory, 'scripts/ci'), { recursive: true });
  fs.writeFileSync(
    path.join(directory, 'scripts/ci/cd-nondeploy-guard.mjs'),
    `process.stdout.write('selected=${marker}\\n');\n`
  );
}

function bindFixtureBootstrap(fixtureBootstrap) {
  const segments = classifierTemplate.split(bootstrapParent);
  assert.equal(segments.length, 2, 'production bootstrap SHA must occur exactly once');
  return segments.join(fixtureBootstrap);
}

function runClassifier(directory, command, before, event = {}) {
  const output = path.join(directory, 'scope-output.txt');
  fs.writeFileSync(output, '');
  const env = {
    ...process.env,
    CD_BEFORE: before,
    CD_TARGET: '',
    CD_STAGING_PREVIEW_SHA: '',
    GITHUB_EVENT_NAME: 'push',
    GITHUB_OUTPUT: output,
    GITHUB_REF: 'refs/heads/main',
    GITHUB_TOKEN: '',
    ...event,
  };
  execFileSync(contractBash(), ['-c', command], { cwd: directory, env });
  return fs.readFileSync(output, 'utf8');
}

test('classifier executes trusted parent code and limits current code to exact bootstrap or deploy-always events', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-parent-guard-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  git(directory, 'init');
  git(directory, 'config', 'user.name', 'CI Test');
  git(directory, 'config', 'user.email', 'ci@example.test');
  for (const module of ['bootstrap', 'provider']) {
    const relative = `scripts/ci/vercel-staging-preview-${module}.mjs`;
    writeFixtureFile(directory, relative, fs.readFileSync(path.join(repositoryRoot, relative)));
  }

  const environmentOwner = 'scripts/ci/run-with-vercel-env-file.mjs';
  writeFixtureFile(
    directory,
    environmentOwner,
    fs.readFileSync(path.join(repositoryRoot, environmentOwner))
  );
  writeFixtureFile(directory, 'wrong-parent.txt', 'wrong parent\n');
  const wrongBootstrap = commit(directory, 'wrong-parent.txt', 'wrong parent');
  writeFixtureFile(directory, 'fixture-bootstrap.txt', 'fixture bootstrap\n');
  const fixtureBootstrap = commit(directory, 'fixture-bootstrap.txt', 'fixture bootstrap');
  const classifierRun = bindFixtureBootstrap(fixtureBootstrap);

  writeFixtureGuard(directory, 'bootstrap-current');
  assert.equal(
    runClassifier(directory, classifierRun, fixtureBootstrap),
    'selected=bootstrap-current\nbootstrap=false\n'
  );
  assert.throws(() => runClassifier(directory, classifierRun, wrongBootstrap));
  assert.equal(fs.readFileSync(path.join(directory, 'scope-output.txt'), 'utf8'), '');

  writeFixtureGuard(directory, 'trusted-parent');
  const trustedBefore = commit(
    directory,
    'scripts/ci/cd-nondeploy-guard.mjs',
    'trusted parent guard'
  );
  writeFixtureGuard(directory, 'untrusted-current');
  assert.equal(
    runClassifier(directory, classifierRun, trustedBefore),
    'selected=trusted-parent\nbootstrap=false\n'
  );
  fs.rmSync(path.join(directory, 'tmp'), { recursive: true, force: true });

  const trustedTarget = path.join(directory, 'tmp/cd-evidence/trusted-parent-guard.mjs');
  for (const prepare of [
    target => fs.writeFileSync(target, 'occupied\n'),
    target => fs.symlinkSync(path.join(directory, 'scripts/ci/cd-nondeploy-guard.mjs'), target),
  ]) {
    fs.mkdirSync(path.dirname(trustedTarget), { recursive: true });
    prepare(trustedTarget);
    assert.throws(() => runClassifier(directory, classifierRun, trustedBefore));
    assert.equal(fs.readFileSync(path.join(directory, 'scope-output.txt'), 'utf8'), '');
    fs.rmSync(path.join(directory, 'tmp'), { recursive: true, force: true });
  }

  for (const event of [
    { GITHUB_EVENT_NAME: 'workflow_dispatch' },
    { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/tags/v3.2.1' },
  ]) {
    assert.equal(
      runClassifier(directory, classifierRun, trustedBefore, event),
      'selected=untrusted-current\nbootstrap=false\n'
    );
  }
});

for (const action of ['prepare-release', 'verify-release-handoff', 'verify-production']) {
  test(`the reviewed parent refuses edits and renames of the ${action} composite`, t => {
    const manifest = 'scripts/ci/cd-nondeploy-scope.json';
    const guard = 'scripts/ci/cd-nondeploy-guard.mjs';
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-preparation-parent-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    git(directory, 'init');
    git(directory, 'config', 'user.name', 'CI Test');
    git(directory, 'config', 'user.email', 'ci@example.test');
    const control = `.github/actions/${action}/action.yml`;
    writeFixtureFile(directory, guard, fs.readFileSync(path.join(repositoryRoot, guard)));
    writeFixtureFile(
      directory,
      manifest,
      JSON.stringify({ version: 1, nonDeployPaths: ['README.md'] })
    );
    writeFixtureFile(directory, control, 'name: parent\n');
    const before = commit(directory, '.', 'trusted parent');
    writeFixtureFile(directory, control, 'name: changed\n');
    const after = commit(directory, control, 'change one control');
    const checkPush = head => {
      assert.throws(
        () =>
          runClassifier(directory, classifierTemplate, before, {
            CD_AFTER: head,
            GITHUB_SHA: head,
            GITHUB_RUN_ATTEMPT: '1',
            GITHUB_RUN_ID: '42',
          }),
        error => String(error.stderr).includes(`control path changed: ${control}`)
      );
      assert.equal(fs.readFileSync(path.join(directory, 'scope-output.txt'), 'utf8'), '');
      fs.rmSync(path.join(directory, 'tmp'), { recursive: true, force: true });
    };
    checkPush(after);
    const renamed = `.github/actions/${action}/action.yaml`;
    writeFixtureFile(directory, control, 'name: parent\n');
    git(directory, 'mv', control, renamed);
    const renameHead = commit(directory, renamed, 'rename the control');
    git(directory, 'config', 'diff.renames', 'true');
    assert.equal(
      git(directory, 'diff', '-M', '--name-status', before, renameHead),
      `R100\t${control}\t${renamed}`
    );
    checkPush(renameHead);
    writeFixtureGuard(directory, 'candidate');
    writeFixtureFile(
      directory,
      manifest,
      JSON.stringify({ version: 1, nonDeployPaths: [control] })
    );
    checkPush(commit(directory, '.', 'try to admit candidate'));
  });
}
