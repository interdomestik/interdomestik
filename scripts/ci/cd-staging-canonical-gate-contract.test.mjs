import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { LEGACY_PROJECT, PREVIEW_PROJECT_ID } from './run-with-vercel-env-file.mjs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import yaml from 'js-yaml';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, '../..');

function readCdWorkflow() {
  return yaml.load(fs.readFileSync(path.join(rootDir, '.github/workflows/cd.yml'), 'utf8'));
}

function findStep(steps, name) {
  return steps.find(step => step?.name === name);
}

test('CD staging gate runs only against canonical staging without deployment fallback', () => {
  const workflow = readCdWorkflow();
  assert.equal(workflow.concurrency.group, 'cd-staging-canonical-${{ github.repository }}');
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  assert.doesNotMatch(workflow.concurrency.group, /github\.(?:ref|run_id)/u);

  const e2eStagingJob = workflow.jobs['e2e-staging'];
  assert.equal(e2eStagingJob.env.BASE_URL, '${{ needs.deploy-staging.outputs.gate_base_url }}');
  assert.equal(e2eStagingJob.env.AUTH_BASE_URL, 'https://staging.interdomestik.com');
  assert.equal(e2eStagingJob.env.RELEASE_GATE_ALLOW_DEPLOYMENT_FALLBACK, 'false');
  assert.equal(
    e2eStagingJob.env.RELEASE_GATE_EXTRA_HOSTNAME,
    '${{ needs.deploy-staging.outputs.hostname }}'
  );
  const gateStep = findStep(e2eStagingJob.steps, 'Run Staging Release Gate');
  assert.ok(gateStep);
  assert.match(gateStep.env.VERCEL_AUTOMATION_BYPASS_SECRET, /secrets\.VERCEL/u);
  assert.match(gateStep.run, /release:gate:raw/);
});

test('only the qualified canonical repeat can promote the protected smoke-tested deployment', () => {
  const cd = readCdWorkflow();
  const preview = yaml.load(
    fs.readFileSync(path.join(rootDir, '.github/workflows/cd-staging-preview.yml'), 'utf8')
  );
  assert.deepEqual(cd.on.workflow_dispatch.inputs.staging_preview_mode, {
    description: 'Protected repeat deployment for staging only',
    type: 'choice',
    options: ['none', 'candidate-only', 'canonical'],
    default: 'none',
  });
  const job = preview.jobs['protected-preview'];
  const deploy = cd.jobs['deploy-staging'];
  const legacy = deploy.steps.find(step => step.id === 'vercel');
  const promote = deploy.steps.find(step => step.id === 'promote');
  assert.equal(legacy.if, "${{ needs.scope.outputs.repeat == '' }}");
  assert.equal(promote.if, "${{ needs.scope.outputs.repeat == 'canonical' }}");
  assert.equal(promote.run, 'bash scripts/ci/run-vercel-staging-preview.sh promote');
  const runner = fs.readFileSync(
    path.join(rootDir, 'scripts/ci/run-vercel-staging-preview.sh'),
    'utf8'
  );
  // Keep whitespace runs intact and stop at the first canonical comparison on the guard line.
  assert.match(
    runner,
    /promote\)\s+verify_dispatch\s+(?=\S)(?:(?!== canonical).)*== canonical.*(?<!\s)\s+node scripts\/ci\/configure-vercel-gate-url\.mjs promote/u
  );
  assert.doesNotMatch(JSON.stringify(promote), /DATABASE_URL|--prod/u);
  assert.equal(promote.env.PREVIEW_DEPLOYMENT_ID, '${{ steps.preview.outputs.deployment_id }}');
  assert.equal(promote.env.PREVIEW_HOST, '${{ steps.preview.outputs.hostname }}');
  assert.equal(promote.env.PREVIEW_SOURCE_ID, '${{ needs.build-staging.outputs.source_id }}');
  assert.equal(
    promote.env.PREVIEW_BACKEND_REVISION,
    '${{ needs.build-staging.outputs.backend_revision }}'
  );
  assert.equal(
    promote.env.VERCEL_OUTPUT_DIGEST,
    '${{ steps.prepare.outputs.vercel_output_digest }}'
  );
  assert.equal(job.outputs.deployment_id, '${{ steps.preview.outputs.deployment_id }}');
  assert.equal(job.env.PREVIEW_BACKEND_REVISION, '${{ inputs.backend_revision }}');
  assert.deepEqual(
    job.steps.filter(step => step.run).map(step => step.run),
    ['prepare', 'deploy', 'evidence', 'cleanup'].map(
      phase => 'bash scripts/ci/run-vercel-staging-preview.sh ' + phase
    )
  );
  assert.ok(job.steps.every(step => !step['continue-on-error']));
  const rollback = cd.jobs['rollback-staging-alias'];
  assert.deepEqual(rollback.needs, ['scope', 'build-staging', 'deploy-staging', 'e2e-staging']);
  // The candidate must remain identifiable even if promotion fails after the provider write.
  assert.equal(
    rollback.env.PREVIEW_DEPLOYMENT_ID,
    '${{ needs.deploy-staging.outputs.preview_id }}'
  );
  assert.equal(rollback.env.PREVIEW_HOST, '${{ needs.deploy-staging.outputs.preview_host }}');
  assert.equal(deploy.outputs.preview_id, promote.env.PREVIEW_DEPLOYMENT_ID);
  assert.equal(deploy.outputs.preview_host, promote.env.PREVIEW_HOST);
  for (const key of ['PREVIEW_SOURCE_ID', 'PREVIEW_BACKEND_REVISION'])
    assert.equal(rollback.env[key], promote.env[key]);
  for (const [name, production] of Object.entries(cd.jobs).filter(
    ([, item]) => item.environment?.name === 'production'
  )) {
    assert.doesNotMatch(
      JSON.stringify(production),
      /staging_preview_mode|outputs\.repeat|steps\.promote/u,
      name
    );
  }
});

test('canonical promotion requires the same attested Preview, smoke and evidence as the isolated job', () => {
  const deploy = readCdWorkflow().jobs['deploy-staging'];
  const isolated = yaml.load(
    fs.readFileSync(path.join(rootDir, '.github/workflows/cd-staging-preview.yml'), 'utf8')
  ).jobs['protected-preview'];
  const [checkout, setup, ordinary, ...steps] = deploy.steps;
  assert.equal(checkout.uses, isolated.steps[0].uses);
  assert.equal(
    setup.with['install-playwright'],
    "${{ needs.scope.outputs.repeat == 'canonical' && 'true' || 'false' }}"
  );
  assert.equal(ordinary.id, 'vercel');
  // Resolve the reusable workflow's inputs to the caller's expressions. Compare every field,
  // including step order, status checks, secret scope, both digests and evidence retention.
  const canonical = isolated.steps.slice(2).map(step => {
    const expected = { ...step, if: "${{ needs.scope.outputs.repeat == 'canonical' }}" };
    if (step.if === '${{ always() }}')
      expected.if = "${{ always() && needs.scope.outputs.repeat == 'canonical' }}";
    if (step.env) {
      expected.env = {
        ...isolated.env,
        CD_TARGET: '${{ inputs.target }}',
        CD_STAGING_PREVIEW_MODE: '${{ inputs.staging_preview_mode }}',
        CD_STAGING_PREVIEW_SHA: '${{ inputs.staging_preview_sha }}',
        COMMIT_SHA: '${{ github.sha }}',
        PREVIEW_SOURCE_ID: '${{ needs.build-staging.outputs.source_id }}',
        PREVIEW_BACKEND_REVISION: '${{ needs.build-staging.outputs.backend_revision }}',
        ...step.env,
        ATTESTED_IMAGE_DIGEST: '${{ needs.build-staging.outputs.image_digest }}',
      };
      if (step.id === 'preview') {
        assert.equal(
          deploy.env.INTERDOMESTIK_VERCEL_IPV4_ONLY,
          step.env.INTERDOMESTIK_VERCEL_IPV4_ONLY
        );
        delete expected.env.INTERDOMESTIK_VERCEL_IPV4_ONLY;
      }
    }
    if (step.name === 'Upload isolated Preview evidence')
      expected.with = { ...step.with, 'if-no-files-found': 'error' };
    return expected;
  });
  assert.deepEqual(steps.slice(0, -3), canonical);
  const [promote, receipt, health] = steps.slice(-3);
  assert.equal(promote.id, 'promote');
  assert.equal(promote['continue-on-error'], undefined);
  assert.equal(
    promote.env.ATTESTED_IMAGE_DIGEST,
    '${{ needs.build-staging.outputs.image_digest }}'
  );
  assert.equal(
    promote.env.VERCEL_AUTOMATION_BYPASS_SECRET,
    '${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}'
  );
  assert.equal(receipt.name, 'Upload staging alias preimage receipt');
  assert.equal(health.name, 'Verify Staging Health and Provenance');
});

function scratch(t) {
  const cwd = fs.mkdtempSync(path.join(tmpdir(), 'canonical-gate-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  return cwd;
}

function stagingBuild(cwd, env) {
  const launcher = path.join(scriptDir, 'run-with-vercel-env-file.mjs');
  return spawnSync(process.execPath, [launcher, 'preview'], {
    cwd,
    env: { INTERDOMESTIK_DEPLOY_ENV: 'staging', ...env },
    encoding: 'utf8',
  });
}

test('ordinary staging refuses K0HT before loading build bindings', t => {
  const result = stagingBuild(scratch(t), { VERCEL_PROJECT_ID: LEGACY_PROJECT });
  assert.equal(result.status, 1);
  assert.equal(result.stderr.trim(), 'staging-preview-legacy-write-refused');
});

test('an unreadable staging environment exits cleanly without an unhandled rejection', t => {
  const cwd = scratch(t);
  fs.mkdirSync(path.join(cwd, '.vercel/.env.preview.local'), { recursive: true });
  const result = stagingBuild(cwd);
  assert.equal(result.status, 1);
  assert.equal(result.stderr.trim(), 'Failed to prepare the Vercel build environment.');
});

test('the actual canonical gate shell preserves failed P0 and failed runtime attestation', t => {
  const cwd = scratch(t);
  const job = readCdWorkflow().jobs['e2e-staging'];
  const gate = findStep(job.steps, 'Run Staging Release Gate');
  fs.writeFileSync(path.join(cwd, 'node'), '#!/bin/sh\nexit "$COLLECT"\n', { mode: 0o700 });
  fs.writeFileSync(
    path.join(cwd, 'pnpm'),
    `#!/bin/sh
test "$RELEASE_GATE_ALLOW_DEPLOYMENT_FALLBACK" = false || exit 85
test -z "$RUNTIME_ATTESTATION_OBSERVER_EMAIL$RUNTIME_ATTESTATION_OBSERVER_PASSWORD" || exit 86
printf '%s\\n' "$*"
exit "$P0"
`,
    { mode: 0o700 }
  );
  for (const [collect, p0, expected] of [
    [0, 7, 7],
    [6, 0, 6],
    [0, 0, 0],
  ]) {
    const result = spawnSync('/bin/bash', ['-c', gate.run], {
      cwd,
      encoding: 'utf8',
      env: {
        PATH: cwd + ':/usr/bin:/bin',
        BASE_URL: job.env.AUTH_BASE_URL,
        AUTH_BASE_URL: job.env.AUTH_BASE_URL,
        EVIDENCE_DIR: cwd,
        RELEASE_GATE_ALLOW_DEPLOYMENT_FALLBACK: job.env.RELEASE_GATE_ALLOW_DEPLOYMENT_FALLBACK,
        COLLECT: String(collect),
        P0: String(p0),
        RUNTIME_ATTESTATION_OBSERVER_EMAIL: 'synthetic',
        RUNTIME_ATTESTATION_OBSERVER_PASSWORD: 'synthetic',
      },
    });
    assert.equal(result.status, expected, result.stderr);
    assert.match(
      result.stdout,
      /--suite p0 --baseUrl https:\/\/staging\.interdomestik\.com --authBaseUrl https:\/\/staging\.interdomestik\.com /u
    );
  }
});

test('local rollback guard admits bound pending and moved receipts and freezes on missing or replayed evidence', t => {
  const cwd = scratch(t);
  const sha = 'a'.repeat(40);
  const revision = '1'.repeat(64);
  const source = { id: 'dpl_Old', host: 'old.vercel.app', sha: 'b'.repeat(40) };
  const candidate = { id: 'dpl_New', host: 'new.vercel.app', sha };
  const env = {
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF: 'refs/heads/main',
    GITHUB_RUN_ID: '101',
    GITHUB_REPOSITORY: 'interdomestik/interdomestik',
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_SHA: sha,
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_WORKFLOW_SHA: sha,
    GITHUB_WORKFLOW_REF: 'interdomestik/interdomestik/.github/workflows/cd.yml@refs/heads/main',
    CD_TARGET: 'staging',
    CD_STAGING_PREVIEW_MODE: 'canonical',
    CD_STAGING_PREVIEW_SHA: sha,
    PREVIEW_HOST: candidate.host,
    PREVIEW_DEPLOYMENT_ID: candidate.id,
    PREVIEW_SOURCE_ID: source.id,
    PREVIEW_BACKEND_REVISION: revision,
    STAGING_PREIMAGE_RECEIPT_PATH: path.join(cwd, 'preimage.json'),
    STAGING_ROLLBACK_RECEIPT_PATH: path.join(cwd, 'rollback.json'),
  };
  const base = {
    version: 2,
    source,
    candidate,
    runId: '101',
    teamId: 'team_test',
    projectId: PREVIEW_PROJECT_ID,
    alias: 'staging.interdomestik.com',
    backendRevision: revision,
    movement: 'assigning',
  };
  const guard = receipt => {
    if (receipt) fs.writeFileSync(env.STAGING_PREIMAGE_RECEIPT_PATH, JSON.stringify(receipt));
    return spawnSync(
      process.execPath,
      [path.join(scriptDir, 'configure-vercel-gate-url.mjs'), 'guard'],
      { env, cwd, encoding: 'utf8' }
    );
  };
  for (const bad of [null, { ...base, runId: '99' }, { ...base, version: 1, aliasMoved: true }]) {
    const result = guard(bad);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(JSON.parse(fs.readFileSync(env.STAGING_ROLLBACK_RECEIPT_PATH)).outcome, 'failed');
  }
  for (const movement of ['assigning', 'moved']) {
    const result = guard({ ...base, movement });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'should_restore=true\n');
  }
});
