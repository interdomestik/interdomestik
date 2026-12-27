import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import yaml from 'js-yaml';

import { byCodeUnit } from './server-mutation/ast.mjs';
import { REPO_ROOT } from './fixtures/screen-contract-check/harness.mjs';

const WORKFLOW = '.github/workflows/screen-contract-report.yml';
const AUDIT = '.github/actions/ci-audit-verdict/action.yml';
const read = relative => fs.readFileSync(path.join(REPO_ROOT, relative), 'utf8');
const workflow = () => yaml.load(read(WORKFLOW));
const stepsOf = () => workflow().jobs['screen-contract-report'].steps;

test('required audit enforces CHK-09 with the trusted base scanner and exact PR merge data', () => {
  const ci = yaml.load(read('.github/workflows/ci.yml'));
  assert.equal(ci.jobs.audit.steps.at(-1).uses, './.github/actions/ci-audit-verdict');
  const [base, reserve, merge, node, pnpm, enforce, restore, candidateSetup] = yaml.load(
    read(AUDIT)
  ).runs.steps;
  const prToMain =
    "github.event_name == 'pull_request' && github.event.pull_request.base.ref == 'main'";
  for (const step of [base, reserve, merge, node, pnpm, enforce, restore])
    assert.equal(step.if, prToMain);
  assert.match(reserve.run, /test ! -e .*test ! -L /u);
  assert.match(base.uses, /^actions\/checkout@[0-9a-f]{40}$/u);
  assert.equal(merge.uses, base.uses);
  assert.equal(base.with.ref, '${{ github.event.pull_request.base.sha }}');
  assert.equal(base.with.path, undefined);
  assert.equal(merge.with.ref, '${{ github.sha }}');
  assert.equal(merge.with.path, '.screen-contract-proof/merge');
  assert.equal(restore.uses, base.uses);
  assert.equal(restore.with.path, undefined);
  assert.equal(restore.with.ref, '${{ env.AUDIT_CHECKOUT_SHA }}');
  for (const step of [base, merge, restore]) {
    assert.equal(step.with['persist-credentials'], false);
    assert.equal(step.with['fetch-depth'], 0);
  }
  assert.match(node.uses, /^actions\/setup-node@[0-9a-f]{40}$/u);
  assert.equal(node.with['node-version-file'], '.nvmrc');
  assert.equal(node.with['package-manager-cache'], false);
  assert.match(pnpm.uses, /^pnpm\/action-setup@[0-9a-f]{40}$/u);
  assert.equal(pnpm.with.dest, '${{ runner.temp }}/screen-contract-pnpm');
  assert.equal(pnpm.with.package_json_file, 'package.json');
  assert.equal(pnpm.with.run_install, false);
  assert.equal(candidateSetup.uses, './.github/actions/setup');
  assert.equal(enforce['continue-on-error'], undefined);
  assert.match(enforce.run, /rev-list --parents -1 HEAD/u);
  assert.match(enforce.run, /\$MERGE_SHA \$BASE_SHA \$HEAD_SHA/u);
  assert.match(enforce.run, /env -i PATH=/u);
  assert.match(enforce.run, /cd "\$GITHUB_WORKSPACE"\n\s*test.*rev-parse HEAD/u);
  assert.match(enforce.run, /pnpm install --frozen-lockfile --ignore-scripts/u);
  assert.match(enforce.run, /screen-contract-check\.mjs --enforcing --repo/u);
  assert.match(enforce.run, /--base "\$BASE_SHA" --head "\$MERGE_SHA"/u);
  assert.match(enforce.run, /\.checks\["CHK-09"\].*\.mode\.head == "fail"/u);
  assert.match(enforce.run, /\.checks\["A11Y"\].*\.mode\.head == "fail"/u);
  assert.match(enforce.run, /\.checks\["CHK-22"\].*\.mode\.head == "fail"/u);
  // New violations: the base's script on the same merge data; its exit is the step's exit.
  assert.match(
    enforce.run,
    /\[\[ -f "\$new_check" \]\] \|\| new_check="\$merge_repo\/\$new_check"/u
  );
  assert.match(
    enforce.run,
    /node "\$new_check" --repo "\$merge_repo" --base "\$BASE_SHA" --head "\$MERGE_SHA" \\\n\s*--report-dir "\$RUNNER_TEMP\/new-violations"\nmv /u
  );
});

test('advisory workflow: non-draft pull requests and pushes to main, read-only, no secrets or remote cache', () => {
  const source = read(WORKFLOW);
  const wf = workflow();
  assert.deepEqual(Object.keys(wf.on).sort(byCodeUnit), ['pull_request', 'push']);
  assert.deepEqual(wf.on.pull_request.types, [
    'opened',
    'synchronize',
    'reopened',
    'ready_for_review',
  ]);
  assert.deepEqual(wf.on.push.branches, ['main']);
  assert.deepEqual(wf.permissions, { contents: 'read' });
  assert.deepEqual(Object.keys(wf.jobs), ['screen-contract-report']);
  const job = wf.jobs['screen-contract-report'];
  assert.equal(job.if, "github.event_name == 'push' || github.event.pull_request.draft == false");
  assert.equal(job.permissions, undefined);
  assert.doesNotMatch(source, /secrets\./u);
  assert.doesNotMatch(source, /TURBO_/u);
  assert.doesNotMatch(source, /pull_request_target|workflow_run/u);
});

// Code review r1 B1 (lead: option a): the scanner, its setup and its dependencies come from the
// trusted base; the head is data, fetched by sha and extracted by the scanner. A base without the
// scanner (the bootstrap PR) reports "no trusted scanner" and runs nothing from the head.
test('advisory workflow: trusted base checkout, head fetched as data, scanner only from the base', () => {
  const steps = stepsOf();
  const byId = Object.fromEntries(steps.filter(step => step.id).map(step => [step.id, step]));
  const [checkout] = steps;
  assert.match(checkout.uses, /^actions\/checkout@[0-9a-f]{40}$/u);
  // r2 B2: a push runs the scanner of the revision before it, never the pushed one.
  assert.equal(
    checkout.with.ref,
    '${{ github.event.pull_request.base.sha || github.event.before }}'
  );
  assert.doesNotMatch(read(WORKFLOW), /ref: [^\n]*github\.sha/u);
  assert.equal(checkout.with['persist-credentials'], false);
  assert.equal(checkout.with['fetch-depth'], 0);
  const source = read(WORKFLOW);
  assert.doesNotMatch(source, /ref: \$\{\{ github\.event\.pull_request\.head\.sha/u);

  const trusted = byId.trusted;
  assert.ok(trusted, 'a step decides whether the base has the scanner');
  assert.match(trusted.run, /scripts\/ci\/screen-contract-check\.mjs/u);
  assert.ok(
    steps.indexOf(trusted) < steps.findIndex(step => step.uses === './.github/actions/setup')
  );

  const setup = steps.find(step => step.uses === './.github/actions/setup');
  assert.equal(setup.if, "steps.trusted.outputs.present == 'true'");

  const fetch = byId.fetch;
  assert.ok(fetch, 'the head is fetched by sha');
  assert.match(fetch.run, /git fetch --no-tags origin "\$\{HEAD_SHA\}"/u);
  assert.doesNotMatch(fetch.run, /checkout|switch/u);

  const scan = byId.scan;
  assert.equal(scan.if, "steps.trusted.outputs.present == 'true'");
  assert.equal(scan['continue-on-error'], true);
  assert.match(
    scan.run,
    /node scripts\/ci\/screen-contract-check\.mjs --base "\$\{BASE_SHA\}" --head "\$\{HEAD_SHA\}"/u
  );
  assert.match(scan.run, /echo "exit=\$\{code\}" >> "\$\{GITHUB_OUTPUT\}"/u);

  const bootstrap = byId.bootstrap;
  assert.equal(bootstrap.if, "steps.trusted.outputs.present != 'true'");
  assert.match(bootstrap.run, /no trusted scanner/u);
  assert.match(bootstrap.run, /tmp\/screen-contract-check\/report\.json/u);

  const upload = byId.upload;
  assert.equal(upload.if, 'always()');
  assert.equal(upload['continue-on-error'], true);
  assert.match(upload.uses, /^actions\/upload-artifact@[0-9a-f]{40}$/u);
  assert.equal(upload.with.path, 'tmp/screen-contract-check/report.json');
  assert.equal(upload.with['if-no-files-found'], 'error');

  const record = steps.at(-1);
  assert.equal(record.if, 'always()');
  assert.equal(record['continue-on-error'], undefined);
  assert.equal(record.env.SCAN_EXIT, '${{ steps.scan.outputs.exit }}');
  assert.equal(record.env.UPLOAD_OUTCOME, '${{ steps.upload.outcome }}');
  assert.equal(record.env.TRUSTED, '${{ steps.trusted.outputs.present }}');
  assert.match(record.run, /replay needed/u);
  assert.match(record.run, /no trusted scanner/u);
  assert.match(record.run, /GITHUB_STEP_SUMMARY/u);
});

test('CI dispatches the scanner through audit, and the scanner does not read workflow code', () => {
  assert.doesNotMatch(read('.github/workflows/ci.yml'), /screen-contract/u);
  const jobs = yaml.load(read('.github/workflows/ci.yml')).jobs;
  const auditJobs = Object.entries(jobs).filter(([, job]) =>
    job.steps?.some(step => step.uses === './.github/actions/ci-audit-verdict')
  );
  assert.deepEqual(
    auditJobs.map(([name]) => name),
    ['audit']
  );
  const scanSteps = yaml
    .load(read(AUDIT))
    .runs.steps.filter(step => step.run?.includes('screen-contract-check.mjs'));
  assert.deepEqual(
    scanSteps.map(step => step.id),
    ['screen_contract']
  );
  const sources = [
    'scripts/ci/screen-contract-check.mjs',
    ...fs
      .readdirSync(path.join(REPO_ROOT, 'scripts/ci/screen-contract'))
      .map(name => `scripts/ci/screen-contract/${name}`),
  ];
  for (const file of sources) assert.doesNotMatch(read(file), /\.github\/workflows/u, file);
});
