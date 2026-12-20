import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import yaml from 'js-yaml';
import { classifyScope } from './cd-nondeploy-guard.mjs';
import { assertPulledPreviewBackend } from './run-with-vercel-env-file.mjs';
import {
  assertPreviewAttestation,
  isPreviewBootstrap,
  previewMode,
} from './vercel-staging-preview-bootstrap.mjs';
import { PREVIEW_PROJECT_ID } from './vercel-staging-preview-provider.mjs';

const SHA = '1'.repeat(40);
const STAGING_REF = 'a'.repeat(20);
const PROD_REF = 'b'.repeat(20);
const HOST = 'interdomestik-staging-candidate.vercel.app';
const BYPASS = 'unit-bypass-canary';
const STAGING_ENV = {
  STAGING_PREVIEW_BOOTSTRAP_SUPABASE_REF: STAGING_REF,
  SUPABASE_PRODUCTION_PROJECT_REF: PROD_REF,
};
const DISPATCH = {
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_REPOSITORY: 'interdomestik/interdomestik',
  GITHUB_RUN_ATTEMPT: '1',
  CD_TARGET: 'staging-preview-bootstrap',
  CD_STAGING_PREVIEW_SHA: SHA,
  GITHUB_SHA: SHA,
};

test('only a fresh exact main dispatch can select the preview bootstrap', () => {
  assert.equal(isPreviewBootstrap(DISPATCH), true);
  for (const target of [undefined, 'staging', 'production'])
    assert.equal(isPreviewBootstrap({ CD_TARGET: target }), false);
  for (const changes of [
    { GITHUB_EVENT_NAME: 'push' },
    { GITHUB_REF: 'refs/tags/v1' },
    { GITHUB_REPOSITORY: 'fork/interdomestik' },
    { GITHUB_RUN_ATTEMPT: '2' },
    { CD_STAGING_PREVIEW_SHA: undefined },
    { CD_STAGING_PREVIEW_SHA: '' },
    { CD_STAGING_PREVIEW_SHA: '{' },
    { CD_STAGING_PREVIEW_SHA: '{}' },
    { CD_STAGING_PREVIEW_SHA: '2'.repeat(40) },
  ])
    assert.throws(
      () => isPreviewBootstrap({ ...DISPATCH, ...changes }),
      /staging-preview-dispatch-refused/u
    );
  assert.throws(
    () => isPreviewBootstrap({ ...DISPATCH, CD_TARGET: 'production' }),
    /staging-preview-mode-required/u
  );
});

test('backend permits only the exact schema-only project bindings and runtime role', () => {
  const bindings = {
    NEXT_PUBLIC_SUPABASE_URL: `https://${STAGING_REF}.supabase.co`,
    SUPABASE_PRODUCTION_PROJECT_REF: PROD_REF,
    DATABASE_URL: `postgres://postgres:synthetic@db.${STAGING_REF}.supabase.co:5432/postgres?sslmode=require`,
    DATABASE_URL_RLS: `postgres://interdomestik_runtime_rls.${STAGING_REF}:synthetic@aws-0-eu.pooler.supabase.com:6543/postgres`,
  };
  assert.doesNotThrow(() => assertPulledPreviewBackend(STAGING_ENV, bindings));
  for (const override of [
    { NEXT_PUBLIC_SUPABASE_URL: `https://${PROD_REF}.supabase.co` },
    { DATABASE_URL: bindings.DATABASE_URL.replace(STAGING_REF, PROD_REF) },
    { DATABASE_URL: bindings.DATABASE_URL + '&host=db.example.com' },
    {
      DATABASE_URL_RLS: bindings.DATABASE_URL_RLS.replace('interdomestik_runtime_rls', 'postgres'),
    },
    { DATABASE_URL_RLS: '' },
    { UPSTASH_REDIS_REST_URL: 'unapproved-redis' },
    { SUPABASE_PRODUCTION_PROJECT_REF: STAGING_REF },
  ])
    assert.throws(
      () => assertPulledPreviewBackend(STAGING_ENV, { ...bindings, ...override }),
      /staging-preview-/u
    );
  assert.throws(
    () =>
      assertPulledPreviewBackend(
        { ...STAGING_ENV, SUPABASE_PRODUCTION_PROJECT_REF: STAGING_REF },
        bindings
      ),
    /reference-refused/u
  );
});

test('browser proof checks the exact staging artifact and both SHA-256 digests', () => {
  const sourceImageDigest = `sha256:${'a'.repeat(64)}`;
  const vercelOutputDigest = `sha256:${'b'.repeat(64)}`;
  const env = {
    GITHUB_SHA: SHA,
    ATTESTED_IMAGE_DIGEST: sourceImageDigest,
    VERCEL_OUTPUT_DIGEST: vercelOutputDigest,
  };
  const proof = { environment: 'staging', commitSha: SHA, sourceImageDigest, vercelOutputDigest };
  assert.doesNotThrow(() => assertPreviewAttestation(proof, env));
  for (const key of Object.keys(proof))
    assert.throws(
      () => assertPreviewAttestation({ ...proof, [key]: 'wrong' }, env),
      /attestation-mismatch/u
    );
});

const readRepo = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const readWorkflow = name => yaml.load(readRepo(`.github/workflows/${name}.yml`));

test('the protected staging image retains the CD attestation signer and preflights before registry access', () => {
  const build = readWorkflow('cd').jobs['build-staging'];
  assert.equal(build.needs, 'scope');
  assert.match(build.if, /scope\.result == 'success'.*scope\.outputs\.deploy == 'true'/u);
  assert.equal(build.outputs.image_tag, '${{ steps.meta.outputs.version }}');
  assert.equal(build.outputs.image_digest, '${{ steps.build.outputs.digest }}');
  assert.deepEqual(build.environment, { name: 'staging' });
  const meta = build.steps.find(step => step.id === 'meta');
  assert.equal(meta.env.CD_BOOTSTRAP, '${{ needs.scope.outputs.bootstrap }}');
  assert.match(meta.run, /vercel-staging-preview-bootstrap\.mjs preflight-build/u);
  assert.ok(
    build.steps.indexOf(meta) <
      build.steps.findIndex(step => step.name === 'Log in to the Container registry')
  );
  assert.equal(
    build.steps.find(step => step.id === 'build').uses,
    './.github/actions/build-attested-image'
  );
  const signer = readRepo('.github/actions/build-attested-image/action.yml');
  assert.match(signer, /signer_workflow="[^"\n]*\.github\/workflows\/cd\.yml"/u);
  assert.match(signer, /--signer-workflow "\$\{signer_workflow\}"/u);
});

test('preview dispatch is isolated from ordinary staging, production, and alias rollback jobs', () => {
  const cd = readWorkflow('cd');
  const job = cd.jobs['bootstrap-staging-preview'];
  const workflow = readWorkflow('cd-staging-preview');
  const preview = workflow.jobs['protected-preview'];
  assert.deepEqual(Object.keys(workflow.on), ['workflow_call']);
  assert.ok(cd.on.workflow_dispatch.inputs.target.options.includes('staging-preview-bootstrap'));
  assert.match(job.if, /outputs\.bootstrap == 'true'/u);
  assert.deepEqual(job.needs, ['scope', 'build-staging']);
  assert.equal(job.uses, './.github/workflows/cd-staging-preview.yml');
  assert.equal(job.with.commit_sha, '${{ github.sha }}');
  assert.equal(job.with.attested_image_digest, '${{ needs.build-staging.outputs.image_digest }}');
  const allowedSecrets = [
    'STAGING_PREVIEW_BOOTSTRAP_BYPASS_SECRET',
    'SUPABASE_PRODUCTION_PROJECT_REF',
    'VERCEL_TOKEN',
  ];
  assert.deepEqual(Object.keys(job.secrets).sort(), allowedSecrets);
  assert.deepEqual(Object.keys(workflow.on.workflow_call.secrets).sort(), allowedSecrets);
  for (const name of allowedSecrets) assert.equal(job.secrets[name], '${{ secrets.' + name + ' }}');
  assert.deepEqual(preview.environment, { name: 'staging' });
  assert.deepEqual(preview.permissions, job.permissions);
  assert.match(
    preview.if,
    /github\.workflow_ref == 'interdomestik\/interdomestik\/\.github\/workflows\/cd\.yml@refs\/heads\/main'/u
  );
  assert.match(
    preview.if,
    /github\.event\.inputs\.staging_preview_sha == github\.sha && inputs\.commit_sha == github\.sha/u
  );
  assert.equal(preview.steps[0].with.ref, '${{ github.sha }}');
  assert.doesNotMatch(
    JSON.stringify(preview),
    /DATABASE_URL|configure-vercel-gate-url|release:gate:raw|assign.*alias/u
  );
  for (const name of ['deploy-staging', 'e2e-staging', 'rollback-staging-alias'])
    assert.match(cd.jobs[name].if, /outputs\.bootstrap == 'false'/u);
  for (const name of [
    'production-evidence',
    'build-production',
    'deploy-production',
    'verify-production',
  ])
    assert.match(cd.jobs[name].if, /inputs\.target == 'production'.*github\.event_name == 'push'/u);
});

test('the trusted parent refuses main-push deployment after edits to extracted CD controls', () => {
  const paths = [
    '.github/workflows/cd-staging-preview.yml',
    'scripts/ci/run-vercel-staging-preview.sh',
    'scripts/ci/run-with-vercel-env-file.mjs',
    'scripts/ci/vercel-staging-preview-bootstrap.mjs',
    'scripts/ci/vercel-staging-preview-browser.mjs',
    'scripts/ci/vercel-staging-preview-provider.mjs',
    'scripts/ci/verify-cd-production-release.sh',
    'scripts/ci/verify-cd-staging-health.sh',
  ];
  for (const file of paths)
    assert.throws(
      () =>
        classifyScope({
          eventName: 'push',
          ref: 'refs/heads/main',
          manifest: { nonDeployPaths: paths },
          changedFiles: [file],
        }),
      /control path changed/u
    );
  assert.equal(
    classifyScope({ eventName: 'workflow_dispatch', ref: 'refs/heads/main' }).deploy,
    true
  );
});

test('ordinary staging build refuses the dedicated project before loading provider runtime settings', () => {
  const build = fileURLToPath(new URL('./run-with-vercel-env-file.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [build, 'preview'], {
    encoding: 'utf8',
    env: { VERCEL_PROJECT_ID: PREVIEW_PROJECT_ID },
  });
  assert.equal(run.status, 1);
  assert.equal(run.stderr.trim(), 'staging-preview-ordinary-cd-refused');
});

test('preview pull uses an exact CLI package version and skips npm lifecycle scripts', () => {
  const script = readRepo('scripts/ci/run-vercel-staging-preview.sh');
  assert.match(
    script,
    /npm exec --yes --ignore-scripts --package=vercel@[0-9]+\.[0-9]+\.[0-9]+ -- vercel pull --yes --environment=preview/u
  );
});

test('executing the preview owner script reaches only the preview target and verifies identity before using the bypass', t => {
  const fixture = mkdtempSync(join(tmpdir(), 'staging-preview-deploy-test-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const mockPath = join(fixture, 'mock-node.sh');
  const mock = `node() {
    printf '%s\\n' "$*" >&2
    case "$*" in
      *bootstrap.mjs\\ mode) printf '%s\\n' 'bootstrap=true' ;;
      *hash-vercel-output*) printf '%s\\n' "$VERCEL_OUTPUT_DIGEST" ;;
      *run-vercel-deploy*) test -z "$(printenv VERCEL_AUTOMATION_BYPASS_SECRET)" || return 11; printf '%s\\n' 'https://${HOST}' ;;
      *fetch-vercel-attestation*) printf '%s\\n' '{}' ;;
      *configure-vercel-gate-url*) return 10 ;;
    esac
  }
  `;
  writeFileSync(mockPath, mock, { mode: 0o600 });
  const env = {
    PATH: process.env.PATH,
    BASH_ENV: mockPath,
    GITHUB_OUTPUT: '/dev/null',
    CD_CALLER_WORKFLOW_REF: 'interdomestik/interdomestik/.github/workflows/cd.yml@refs/heads/main',
    ENABLE_VERCEL_DEPLOYMENTS: '1',
    GITHUB_SHA: SHA,
    COMMIT_SHA: SHA,
    ATTESTED_IMAGE_DIGEST: `sha256:${'a'.repeat(64)}`,
    VERCEL_OUTPUT_DIGEST: `sha256:${'b'.repeat(64)}`,
    VERCEL_AUTOMATION_BYPASS_SECRET: BYPASS,
  };
  const execute = values =>
    spawnSync('bash', ['scripts/ci/run-vercel-staging-preview.sh', 'deploy'], {
      cwd: fileURLToPath(new URL('../..', import.meta.url)),
      encoding: 'utf8',
      env: values,
    });
  const result = execute(env);
  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stderr,
    /preflight-deploy[\s\S]*run-vercel-deploy-with-timeout.*--target=preview/u
  );
  assert.doesNotMatch(result.stderr, /configure-vercel-gate-url|--prod/u);
  const identify = result.stderr.indexOf('mjs identify');
  const attestation = result.stderr.indexOf('fetch-vercel-attestation');
  assert.ok(identify >= 0 && attestation > identify);
  const refused = execute({
    ...env,
    CD_CALLER_WORKFLOW_REF: env.CD_CALLER_WORKFLOW_REF.replace('cd.yml', 'other.yml'),
  });
  assert.equal(refused.status, 1);
  assert.equal(refused.stderr.trim(), 'staging-preview-artifact-dispatch-refused');
});

test('repeat only accepts a fresh approved main dispatch', () => {
  const env = {
    ...DISPATCH,
    CD_TARGET: 'staging',
    GITHUB_RUN_ID: '123',
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_WORKFLOW_SHA: SHA,
    GITHUB_WORKFLOW_REF: 'interdomestik/interdomestik/.github/workflows/cd.yml@refs/heads/main',
  };
  for (const mode of ['candidate-only', 'canonical']) {
    const repeat = { ...env, CD_STAGING_PREVIEW_MODE: mode };
    assert.equal(previewMode(repeat), mode);
    for (const key of Object.keys(repeat))
      assert.throws(() => previewMode({ ...repeat, [key]: 'wrong' }), /staging-preview-/u, key);
  }
});
