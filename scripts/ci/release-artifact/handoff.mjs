import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  fstatSync,
  mkdirSync,
  openSync,
  readSync,
  symlinkSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { HEX, matches } from '../migration-phase/proof.mjs';
import {
  collectTree,
  fileHash,
  MAX_ARCHIVE,
  MAX_ENTRIES,
  safePath,
  validateTree,
} from './artifact.mjs';
import {
  assertApproval,
  assertCurrentPreparation,
  preparationReceipt,
  REPOSITORY,
} from './dispatch.mjs';
import { encode } from '../release-identity/entry.mjs';
import { byCodeUnit, codeOf } from '../release-identity/errors.mjs';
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
const BLOCK = 512;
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

function field(header, offset, length) {
  const bytes = header.subarray(offset, offset + length);
  const end = bytes.indexOf(0);
  if (end === -1) return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  check(
    bytes.subarray(end).every(value => value === 0),
    REFUSED
  );
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, end));
}

function number(header, offset, length) {
  const value = field(header, offset, length).trim();
  check(/^[0-7]+$/u.test(value), REFUSED);
  return Number.parseInt(value, 8);
}

function readAt(fd, bytes, offset) {
  check(readSync(fd, bytes, 0, bytes.length, offset) === bytes.length, REFUSED);
  return bytes;
}

function parseHeader(header, data) {
  const sum = header.reduce(
    (total, byte, index) => total + (index >= 148 && index < 156 ? 32 : byte),
    0
  );
  // POSIX writes checksum with a NUL and trailing space.
  const checksum = header.subarray(148, 156).toString('ascii');
  check(/^[0-7]{6}\0 $/u.test(checksum) && Number.parseInt(checksum, 8) === sum, REFUSED);
  check(field(header, 257, 6) === 'ustar' && field(header, 263, 2) === '00', REFUSED);
  const type = { 0: 'file', 5: 'directory', 2: 'symlink' }[field(header, 156, 1)];
  check(type, REFUSED);
  const prefix = field(header, 345, 155);
  let name = field(header, 0, 100);
  if (type === 'directory' && name.endsWith('/')) name = name.slice(0, -1);
  const path = safePath(prefix ? `${prefix}/${name}` : name);
  const size = number(header, 124, 12);
  const mode = number(header, 100, 8);
  const target = field(header, 157, 100);
  check(size <= MAX_ARCHIVE && (type === 'file' || size === 0), REFUSED);
  check(type === 'symlink' ? Boolean(target) : !target, REFUSED);
  return { path, type, size, mode, target, data };
}

function scanArchive(fd) {
  const size = fstatSync(fd).size;
  check(size >= 2 * BLOCK && size <= MAX_ARCHIVE && size % BLOCK === 0, REFUSED);
  const entries = [];
  const header = Buffer.alloc(BLOCK);
  for (let offset = 0; offset < size;) {
    readAt(fd, header, offset);
    if (header.every(value => value === 0)) {
      check(size - offset >= 2 * BLOCK && size - offset <= 20 * BLOCK, REFUSED);
      check(
        readAt(fd, Buffer.alloc(size - offset), offset).every(value => value === 0),
        REFUSED
      );
      validateTree(entries);
      topology(entries);
      return entries;
    }
    check(entries.length < MAX_ENTRIES, REFUSED);
    const entry = parseHeader(header, offset + BLOCK);
    entries.push(entry);
    offset = entry.data + Math.ceil(entry.size / BLOCK) * BLOCK;
  }
  check(false, REFUSED);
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

export function restoreArchive(file, destination, expectedSha256) {
  check(matches(HEX, expectedSha256) && fileHash(file) === expectedSha256, REFUSED);
  const fd = openSync(file, 'r');
  try {
    const tree = scanArchive(fd);
    mkdirSync(destination, { mode: 0o700 });
    const directories = tree
      .filter(item => item.type === 'directory')
      .sort((left, right) => left.path.length - right.path.length);
    for (const item of directories) mkdirSync(join(destination, item.path), { mode: 0o700 });
    const buffer = Buffer.alloc(256 * 1024);
    for (const item of tree) {
      if (item.type === 'file') copyEntry(fd, item, join(destination, item.path), buffer);
      if (item.type === 'symlink') symlinkSync(item.target, join(destination, item.path));
    }
    for (const item of directories.reverse()) chmodSync(join(destination, item.path), item.mode);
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

export function packArchive(directory, file) {
  const expected = collectTree(directory);
  topology(expected);
  execFileSync('tar', ['--format=ustar', '-C', directory, '-cf', file, 'output', 'evidence'], {
    stdio: 'ignore',
  });
  const fd = openSync(file, 'r');
  try {
    const archived = archiveInventory(fd, scanArchive(fd));
    check(encode(archived).equals(encode(expected)), 'HANDOFF_PUBLISH_REFUSED');
  } finally {
    closeSync(fd);
  }
  return fileHash(file);
}

function ghJson(endpoint) {
  return JSON.parse(
    execFileSync('gh', ['api', endpoint], {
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
      check(fileHash(first) === uploadDigest(env.RELEASE_UPLOAD_DIGEST), REFUSED);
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
