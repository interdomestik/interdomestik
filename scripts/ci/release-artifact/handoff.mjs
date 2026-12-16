import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, mkdirSync, openSync, symlinkSync, writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { HEX, matches } from '../migration-phase/proof.mjs';
import { collectTree, fileHash, validateTree } from './artifact.mjs';
import {
  assertApproval,
  assertCurrentPreparation,
  preparationReceipt,
  REPOSITORY,
} from './dispatch.mjs';
import { encode } from '../release-identity/entry.mjs';
import { byCodeUnit, codeOf } from '../release-identity/errors.mjs';
import { ghBinary } from './gh-binary.mjs';
import { readAt, scanArchive, writeArchive } from './handoff-tar.mjs';
import { artifactPath, runnerPath } from './paths.mjs';
import { BUNDLES } from './provenance.mjs';
import { check, positive } from '../release-identity/schema.mjs';

const REFUSED = 'HANDOFF_RESTORE_REFUSED';
const PRODUCER_REFUSED = 'PRODUCER_IDENTITY_REFUSED';
const EVIDENCE = new Set([
  'inventory.json',
  'configuration.json',
  'provenance.json',
  'producer.json',
  ...BUNDLES.map(([name]) => name),
]);
function topology(tree) {
  check(
    tree.some(item => item.path === 'output' && item.type === 'directory'),
    REFUSED
  );
  check(
    tree.some(item => item.path === 'evidence' && item.type === 'directory'),
    REFUSED
  );
  const found = new Set();
  for (const item of tree) {
    if (item.path === 'output' || item.path === 'evidence') continue;
    if (item.path.startsWith('output/')) continue;
    const [parent, name, ...extra] = item.path.split('/');
    check(
      parent === 'evidence' && EVIDENCE.has(name) && !extra.length && item.type === 'file',
      REFUSED
    );
    found.add(name);
  }
  check(found.size === EVIDENCE.size, REFUSED);
  // Archive-root links must remain within output, even if they resolve inside this archive.
  validateTree(
    tree
      .filter(item => item.path.startsWith('output/'))
      .map(item => ({
        ...item,
        path: item.path.slice('output/'.length),
      }))
  );
}

function copyEntry(fd, item, path, buffer) {
  const out = openSync(path, 'wx', 0o600);
  try {
    for (let done = 0; done < item.size;) {
      const bytes = buffer.subarray(0, Math.min(buffer.length, item.size - done));
      readAt(fd, bytes, item.data + done);
      check(writeSync(out, bytes) === bytes.length, REFUSED);
      done += bytes.length;
    }
  } finally {
    closeSync(out);
  }
  chmodSync(path, item.mode);
}

export function restoreArchive(archive, target, expectedSha256) {
  const file = runnerPath(archive, REFUSED);
  const destination = runnerPath(target, REFUSED);
  check(matches(HEX, expectedSha256) && fileHash(file) === expectedSha256, REFUSED);
  const fd = openSync(file, 'r');
  try {
    const tree = validateTree(scanArchive(fd));
    topology(tree);
    mkdirSync(destination, { mode: 0o700 });
    const directories = tree
      .filter(item => item.type === 'directory')
      .sort((left, right) => left.path.length - right.path.length);
    const local = item => artifactPath(destination, item.path, REFUSED);
    for (const item of directories) mkdirSync(local(item), { mode: 0o700 });
    const buffer = Buffer.alloc(256 * 1024);
    for (const item of tree) {
      if (item.type === 'file') copyEntry(fd, item, local(item), buffer);
      if (item.type === 'symlink') symlinkSync(item.target, local(item));
    }
    for (const item of directories.reverse()) chmodSync(local(item), item.mode);
  } finally {
    closeSync(fd);
  }
}

function archiveInventory(fd, tree) {
  const buffer = Buffer.alloc(256 * 1024);
  return tree
    .map(item => {
      const { path, mode, type, size, target, data } = item;
      if (type === 'directory') return { path, mode, type };
      if (type === 'symlink') return { path, mode: 0o777, type, target };
      const hash = createHash('sha256');
      for (let offset = 0; offset < size;) {
        const bytes = buffer.subarray(0, Math.min(buffer.length, size - offset));
        hash.update(readAt(fd, bytes, data + offset));
        offset += bytes.length;
      }
      return { path, mode, type, size, sha256: hash.digest('hex') };
    })
    .sort((left, right) => byCodeUnit(left.path, right.path));
}

export function packArchive(source, archive) {
  const directory = runnerPath(source, 'HANDOFF_PUBLISH_REFUSED');
  const file = runnerPath(archive, 'HANDOFF_PUBLISH_REFUSED');
  const expected = collectTree(directory);
  topology(expected);
  writeArchive(directory, file, expected);
  const fd = openSync(file, 'r');
  try {
    const archived = archiveInventory(fd, validateTree(scanArchive(fd)));
    check(encode(archived).equals(encode(expected)), 'HANDOFF_PUBLISH_REFUSED');
  } finally {
    closeSync(fd);
  }
  return fileHash(file);
}

function ghJson(endpoint) {
  return JSON.parse(
    execFileSync(ghBinary('HANDOFF_PUBLISH_REFUSED'), ['api', endpoint], {
      encoding: 'utf8',
      maxBuffer: 2 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  );
}

export function uploadDigest(value) {
  const hash = typeof value === 'string' && value.startsWith('sha256:') ? value.slice(7) : value;
  check(matches(HEX, hash), PRODUCER_REFUSED);
  return hash;
}

export function verifyTransport(receipt, env, api = ghJson) {
  const run = receipt.runId;
  const attempt = receipt.runAttempt;
  const id = Number(env.RELEASE_ARTIFACT_ID);
  check(
    /^[1-9]\d*$/u.test(env.RELEASE_ARTIFACT_ID ?? '') &&
      positive(id) &&
      env.RELEASE_PRODUCER_RUN_ID === String(run) &&
      env.RELEASE_PRODUCER_ATTEMPT === String(attempt) &&
      env.RELEASE_PRODUCER_SHA === receipt.sha &&
      env.RELEASE_PRODUCER_SCOPE_SHA256 === env.RELEASE_SCOPE_SHA256,
    PRODUCER_REFUSED
  );
  const runs = `repos/${REPOSITORY}/actions/runs/${run}`;
  assertCurrentPreparation(api(runs), run, receipt.sha);
  const jobs = api(`${runs}/attempts/${attempt}/jobs?per_page=100`);
  check(
    Array.isArray(jobs.jobs) && jobs.jobs.length === jobs.total_count && jobs.total_count < 100,
    PRODUCER_REFUSED
  );
  const producers = jobs.jobs.filter(job => job.name === 'prepare-release');
  check(producers.length === 1, PRODUCER_REFUSED);
  const [job] = producers;
  check(
    job.run_id === run &&
      job.run_attempt === attempt &&
      job.head_sha === receipt.sha &&
      job.status === 'completed' &&
      job.conclusion === 'success',
    PRODUCER_REFUSED
  );
  const artifact = api(`repos/${REPOSITORY}/actions/artifacts/${id}`);
  check(
    artifact.id === id &&
      artifact.expired === false &&
      artifact.name === `release-preparation-${run}-${attempt}` &&
      artifact.workflow_run?.id === run &&
      artifact.workflow_run?.head_sha === receipt.sha &&
      typeof artifact.digest === 'string' &&
      artifact.digest.startsWith('sha256:') &&
      uploadDigest(artifact.digest) === uploadDigest(env.RELEASE_UPLOAD_DIGEST),
    PRODUCER_REFUSED
  );
  return id;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [mode, first, second] = process.argv.slice(2);
    const env = process.env;
    if (mode === 'pack') {
      process.stdout.write(`archive_sha256=${packArchive(first, second)}\n`);
    } else if (mode === 'restore') {
      restoreArchive(first, second, env.RELEASE_ARCHIVE_SHA256);
    } else if (mode === 'verify-download') {
      const download = runnerPath(first, REFUSED);
      check(fileHash(download) === uploadDigest(env.RELEASE_UPLOAD_DIGEST), REFUSED);
    } else if (mode === 'transport') {
      const receipt = preparationReceipt(env);
      assertApproval(receipt, env);
      process.stdout.write(`${verifyTransport(receipt, env)}\n`);
    } else {
      check(false, REFUSED);
    }
  } catch (error) {
    console.error(codeOf(error));
    process.exitCode = 1;
  }
}
