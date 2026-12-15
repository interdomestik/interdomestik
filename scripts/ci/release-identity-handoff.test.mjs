import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { collectTree, fileHash } from './release-identity/artifact.mjs';
import { packArchive, restoreArchive, verifyTransport } from './release-identity/handoff.mjs';

const evidenceFiles = [
  'inventory.json',
  'configuration.json',
  'provenance.json',
  'producer.json',
  'image-provenance.bundle',
  'image-sbom.bundle',
  'inventory.bundle',
];

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'release-handoff-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const staging = join(root, '.vercel');
  mkdirSync(join(staging, 'output'), { recursive: true });
  mkdirSync(join(staging, 'evidence'));
  writeFileSync(join(staging, 'output/.hidden'), 'preserve', { mode: 0o755 });
  symlinkSync('.hidden', join(staging, 'output/link'));
  for (const name of evidenceFiles) writeFileSync(join(staging, 'evidence', name), name);
  return { root, staging, archive: join(root, 'release.tar') };
}

test('pack, remove source .vercel and restore into a fresh private tree', t => {
  const { root, staging, archive } = fixture(t);
  const tree = collectTree(staging);
  const sha = packArchive(staging, archive);
  const restored = join(root, 'restored');
  rmSync(staging, { recursive: true });
  restoreArchive(archive, restored, sha);
  assert.deepEqual(collectTree(restored), tree);
  assert.equal(statSync(restored).mode & 0o777, 0o700);
  assert.throws(() => restoreArchive(archive, restored, sha));
  const changed = readFileSync(archive);
  changed[520] ^= 1;
  writeFileSync(archive, changed);
  assert.throws(
    () => restoreArchive(archive, join(root, 'different'), sha),
    /HANDOFF_RESTORE_REFUSED/u
  );
});

test('missing bundles, extra files and output-to-evidence links refuse', t => {
  const { staging, archive } = fixture(t);
  const leaked = join(staging, 'output/leaked');
  symlinkSync('../evidence/inventory.json', leaked);
  assert.throws(() => packArchive(staging, archive));
  rmSync(leaked);
  const extra = join(staging, 'evidence/unexpected');
  writeFileSync(extra, 'extra');
  assert.throws(() => packArchive(staging, archive));
  rmSync(extra);
  rmSync(join(staging, 'evidence/inventory.bundle'));
  assert.throws(() => packArchive(staging, archive));
});

test('archive validation rejects traversal before touching the destination', t => {
  const { root, staging, archive } = fixture(t);
  packArchive(staging, archive);
  const bytes = readFileSync(archive);
  bytes.fill(0, 0, 100);
  bytes.write('../escape/', 0);
  bytes.fill(32, 148, 156);
  const sum = bytes.subarray(0, 512).reduce((total, byte) => total + byte, 0);
  bytes.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  writeFileSync(archive, bytes);
  const destination = join(root, 'restored');
  assert.throws(() => restoreArchive(archive, destination, fileHash(archive)));
  assert.throws(() => statSync(destination), { code: 'ENOENT' });
});

test('transport resolves current successful producer and independent immutable artifact metadata', () => {
  const sha = 'a'.repeat(40);
  const repository = { full_name: 'interdomestik/interdomestik' };
  const receipt = { sha, runId: 42, runAttempt: 1 };
  const env = {
    RELEASE_PRODUCER_RUN_ID: '42',
    RELEASE_PRODUCER_ATTEMPT: '1',
    RELEASE_PRODUCER_SHA: sha,
    RELEASE_PRODUCER_SCOPE_SHA256: 'b'.repeat(64),
    RELEASE_SCOPE_SHA256: 'b'.repeat(64),
    RELEASE_ARTIFACT_ID: '701',
    RELEASE_UPLOAD_DIGEST: 'c'.repeat(64),
  };
  const current = {
    id: 42,
    run_attempt: 1,
    head_sha: sha,
    path: '.github/workflows/cd.yml',
    event: 'workflow_dispatch',
    head_branch: 'main',
    status: 'in_progress',
    repository,
    head_repository: repository,
  };
  const job = {
    run_id: 42,
    run_attempt: 1,
    head_sha: sha,
    name: 'prepare-release',
    status: 'completed',
    conclusion: 'success',
  };
  const artifact = {
    id: 701,
    expired: false,
    name: 'release-preparation-42-1',
    workflow_run: { id: 42, head_sha: sha },
    digest: `sha256:${env.RELEASE_UPLOAD_DIGEST}`,
  };
  const api = (currentRun, producerJob, uploaded) => endpoint => {
    if (endpoint.endsWith('/actions/runs/42')) return currentRun;
    if (endpoint.endsWith('/attempts/1/jobs?per_page=100'))
      return { total_count: 1, jobs: [producerJob] };
    return uploaded;
  };
  assert.equal(verifyTransport(receipt, env, api(current, job, artifact)), 701);
  for (const [context, currentRun, producerJob, uploaded] of [
    [{ ...env, RELEASE_PRODUCER_ATTEMPT: '2' }, current, job, artifact],
    [env, { ...current, run_attempt: 2 }, job, artifact],
    [env, current, { ...job, conclusion: 'failure' }, artifact],
    [env, current, { ...job, run_id: 43 }, artifact],
    [env, current, { ...job, run_attempt: 2 }, artifact],
    [env, current, job, { ...artifact, expired: true }],
    [env, current, job, { ...artifact, id: 702 }],
    [env, current, job, { ...artifact, digest: `sha256:${'d'.repeat(64)}` }],
  ]) {
    assert.throws(() => verifyTransport(receipt, context, api(currentRun, producerJob, uploaded)));
  }
});
