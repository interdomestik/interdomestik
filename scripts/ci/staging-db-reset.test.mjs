import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { catalogSha256, resetManifest, stagingResetAdmission } from './staging-db-reset.mjs';

const sha = 'a'.repeat(40);
const dispatch = {
  GITHUB_REPOSITORY: 'interdomestik/interdomestik',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_WORKFLOW_REF:
    'interdomestik/interdomestik/.github/workflows/staging-db-reset.yml@refs/heads/main',
  GITHUB_RUN_ATTEMPT: '1',
  GITHUB_SHA: sha,
  STAGING_RESET_APPROVED_HEAD: sha,
  STAGING_RESET_MANIFEST_SHA256: resetManifest.exportSha256,
  STAGING_RESET_PROJECT_REF: resetManifest.projectRef,
};

test('only the exact first-attempt main dispatch can reach the manifest disposition', () => {
  for (const variables of [
    { GITHUB_REPOSITORY: 'unrelated/repo' },
    { GITHUB_EVENT_NAME: 'pull_request_target' },
    { GITHUB_REF: 'refs/heads/unreviewed' },
    { GITHUB_WORKFLOW_REF: 'untrusted' },
    { GITHUB_RUN_ATTEMPT: '2' },
    { STAGING_RESET_APPROVED_HEAD: 'b'.repeat(40) },
    { GITHUB_SHA: 'main', STAGING_RESET_APPROVED_HEAD: 'main' },
  ]) {
    assert.equal(stagingResetAdmission({ ...dispatch, ...variables }), 'RESET_DISPATCH_REFUSED');
  }
});

test('other refs and drift refuse, and the sealed snapshot cannot activate dispatch', () => {
  for (const wrongRef of ['xjyseqtfuxcuviiankhy', 'exampleproduction0x', '', undefined]) {
    assert.equal(
      stagingResetAdmission({ ...dispatch, STAGING_RESET_PROJECT_REF: wrongRef }),
      'RESET_TARGET_REFUSED'
    );
  }
  assert.equal(
    stagingResetAdmission({ ...dispatch, STAGING_RESET_MANIFEST_SHA256: 'f'.repeat(64) }),
    'RESET_MANIFEST_DRIFT'
  );
  assert.equal(
    stagingResetAdmission({ ...dispatch, STAGING_RESET_FORCE: 'yes' }),
    'RESET_MANIFEST_HOLD'
  );
});

test('catalog seal normalizes object key order and preserves array order and Unicode', () => {
  const catalog = { a: [{ z: 'ç', a: 'ë' }, { a: 2 }], b: null };
  assert.equal(
    catalogSha256(catalog),
    catalogSha256({ b: null, a: [{ a: 'ë', z: 'ç' }, { a: 2 }] })
  );
  assert.notEqual(catalogSha256(catalog), catalogSha256({ ...catalog, a: catalog.a.toReversed() }));
});

test('protected workflow has only the staged no-credential admission path', () => {
  const path = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../.github/workflows/staging-db-reset.yml'
  );
  const source = readFileSync(path, 'utf8');
  const workflow = yaml.load(source);
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  const job = workflow.jobs['staging-reset'];
  assert.deepEqual(job.environment, { name: 'staging' });
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  assert.equal(job.steps[0].with['persist-credentials'], false);
  assert.equal(job.steps[1].run, 'node scripts/ci/staging-db-reset-dispatch.mjs');
  assert.doesNotMatch(source, /secrets\.|(DATABASE|SUPABASE)_/u);
});
