import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
import { dirname, join } from 'node:path';
import test from 'node:test';
import { collectTree, fileHash } from './release-artifact/artifact.mjs';
import { packArchive, restoreArchive, verifyTransport } from './release-artifact/handoff.mjs';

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

test('Next 16.4.5 traced paths and pnpm links survive a deterministic PAX round trip', t => {
  const { root, staging, archive } = fixture(t);
  const runtime =
    'node_modules/.pnpm/next@16.4.5_patch_hash=9471ca2ea404c9240ec4984f31aa1ce80017844a78439e530fd9bdb5f3376914_cecf5872433b6a7cfee5e962b0472e4f/node_modules/next';
  const functionPath = 'output/functions/api/health.func';
  const packagedRuntime = `${functionPath}/${runtime}/dist/compiled/next-server/server.runtime.prod.js`;
  const linkTarget = `../../../${runtime}`;
  assert.equal(Buffer.byteLength(packagedRuntime), 239);
  assert.equal(Buffer.byteLength(linkTarget), 166);
  const link = join(staging, functionPath, 'apps/web/node_modules/next');
  mkdirSync(dirname(link), { recursive: true });
  mkdirSync(dirname(join(staging, packagedRuntime)), { recursive: true });
  writeFileSync(join(staging, packagedRuntime), 'Next runtime');
  symlinkSync(linkTarget, link);

  const tree = collectTree(staging);
  const sha = packArchive(staging, archive);
  assert.equal(packArchive(staging, join(root, 'again.tar')), sha);
  const restored = join(root, 'restored');
  restoreArchive(archive, restored, sha);
  assert.deepEqual(collectTree(restored), tree);
  const viaTar = join(root, 'standard-tar');
  mkdirSync(viaTar);
  execFileSync('tar', ['-xf', archive, '-C', viaTar]);
  const throughLink = `${functionPath}/apps/web/node_modules/next/dist/compiled/next-server/server.runtime.prod.js`;
  for (const directory of [restored, viaTar]) {
    assert.equal(readFileSync(join(directory, throughLink), 'utf8'), 'Next runtime');
  }

  for (const [key, value] of [
    ['path', packagedRuntime],
    ['linkpath', linkTarget],
  ]) {
    const bytes = readFileSync(archive);
    const offset = bytes.indexOf(`${key}=${value}\n`);
    assert.ok(offset >= 0);
    bytes.write('/', offset + key.length + 1);
    const invalid = join(root, `invalid-${key}.tar`);
    const destination = join(root, `refused-${key}`);
    writeFileSync(invalid, bytes);
    assert.throws(() => restoreArchive(invalid, destination, fileHash(invalid)));
    assert.throws(() => statSync(destination), { code: 'ENOENT' });
  }
});

test('archive validation rejects traversal, device files and oversized entries before restoring', t => {
  const { root, staging, archive } = fixture(t);
  packArchive(staging, archive);
  const valid = readFileSync(archive);
  for (const [offset, length, value] of [
    [0, 100, '../escape/'],
    [156, 1, '3'],
    [124, 12, '77777777777'],
  ]) {
    const invalid = Buffer.from(valid);
    invalid.fill(0, offset, offset + length);
    invalid.write(value, offset);
    invalid.fill(32, 148, 156);
    const sum = invalid.subarray(0, 512).reduce((total, byte) => total + byte, 0);
    invalid.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
    const path = join(root, `invalid-${offset}.tar`);
    const destination = join(root, `refused-${offset}`);
    writeFileSync(path, invalid);
    assert.throws(() => restoreArchive(path, destination, fileHash(path)));
    assert.throws(() => statSync(destination), { code: 'ENOENT' });
  }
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
