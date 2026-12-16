import { createHash } from 'node:crypto';
import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readlinkSync,
  readdirSync,
  readSync,
  writeFileSync,
} from 'node:fs';
import { posix } from 'node:path';
import { COMMIT, DIGEST, HEX, ID, matches } from '../migration-phase/proof.mjs';
import { validateStamp } from './build.mjs';
import { REPOSITORY } from './dispatch.mjs';
import { artifactPath, runnerPath } from './paths.mjs';
import { encode, sha256 } from '../release-identity/entry.mjs';
import { byCodeUnit } from '../release-identity/errors.mjs';
import { check, exact, positive } from '../release-identity/schema.mjs';
import { parseBytes } from '../release-identity/strict-json.mjs';

export const MANIFEST = 'static/.well-known/interdomestik-release-attestation.json';
export const MAX_INVENTORY = 16 * 1024 * 1024;
export const MAX_ENTRIES = 65_536;
export const MAX_ARCHIVE = 2 * 1024 ** 3;
export const MAX_PATH_BYTES = 512;
const REFUSED = 'OUTPUT_INVENTORY_REFUSED';
const SEGMENT = /^[^/\\\u0000-\u001f\u007f]+$/u;

export function safePath(path) {
  check(typeof path === 'string' && Buffer.byteLength(path) <= MAX_PATH_BYTES, REFUSED);
  check(
    path
      .split('/')
      .every(
        item => Buffer.byteLength(item) <= 255 && SEGMENT.test(item) && !['.', '..'].includes(item)
      ),
    REFUSED
  );
  return path;
}

export function fileHash(path) {
  const hash = createHash('sha256');
  const fd = openSync(path, 'r');
  const bytes = Buffer.alloc(256 * 1024);
  try {
    let count;
    while ((count = readSync(fd, bytes)) > 0) hash.update(bytes.subarray(0, count));
  } finally {
    closeSync(fd);
  }
  return hash.digest('hex');
}

export function readBounded(path, size) {
  const info = lstatSync(path);
  check(info.isFile() && info.size > 0 && info.size <= size, REFUSED);
  const bytes = readFileSync(path);
  check(bytes.length === info.size, REFUSED);
  return bytes;
}

function resolveLink(entry, index) {
  const queue = entry.target.split('/');
  const resolved = entry.path.split('/').slice(0, -1);
  let expansions = 0;
  while (queue.length) {
    const segment = queue.shift();
    if (segment === '.') continue;
    if (segment === '..') {
      check(resolved.length > 0, REFUSED);
      resolved.pop();
      continue;
    }
    check(SEGMENT.test(segment), REFUSED);
    const next = index.get([...resolved, segment].join('/'));
    check(next, REFUSED);
    if (next.type === 'symlink') {
      check(++expansions <= 40, REFUSED);
      queue.unshift(...next.target.split('/'));
    } else {
      check(!queue.length || next.type === 'directory', REFUSED);
      resolved.push(segment);
    }
  }
  check(resolved.length > 0, REFUSED);
  return resolved.join('/');
}

export function validateTree(entries) {
  check(entries.length > 0 && entries.length <= MAX_ENTRIES, REFUSED);
  const index = new Map();
  const edges = new Map();
  for (const item of entries) {
    safePath(item.path);
    check(
      !index.has(item.path) && Number.isInteger(item.mode) && item.mode >= 0 && item.mode <= 0o777,
      REFUSED
    );
    index.set(item.path, item);
  }
  for (const item of entries) {
    const parent = posix.dirname(item.path);
    if (parent !== '.') {
      check(index.get(parent)?.type === 'directory', REFUSED);
      if (!edges.has(parent)) edges.set(parent, []);
      edges.get(parent).push(item.path);
    }
    if (item.type === 'symlink') {
      check(
        typeof item.target === 'string' &&
          Buffer.byteLength(item.target) <= 255 &&
          item.target.split('/').every(segment => SEGMENT.test(segment)),
        REFUSED
      );
      edges.set(item.path, [resolveLink(item, index)]);
    } else {
      check(item.type === 'file' || item.type === 'directory', REFUSED);
    }
  }
  const active = new Set();
  const completed = new Set();
  function walk(path) {
    check(!active.has(path) && active.size < 256, REFUSED);
    if (completed.has(path)) return;
    active.add(path);
    for (const next of edges.get(path) ?? []) walk(next);
    active.delete(path);
    completed.add(path);
  }
  for (const path of index.keys()) walk(path);
  return entries;
}

export function collectTree(root) {
  check(lstatSync(root).isDirectory(), REFUSED);
  const entries = [];
  function walk(directory, relative) {
    for (const name of readdirSync(directory)) {
      check(entries.length < MAX_ENTRIES, REFUSED);
      const path = safePath(relative ? `${relative}/${name}` : name);
      const local = artifactPath(root, path, REFUSED, 'entry');
      const stat = lstatSync(local);
      const mode = stat.mode & 0o7777;
      if (stat.isDirectory()) {
        entries.push({ path, mode, type: 'directory' });
        walk(local, path);
      } else if (stat.isFile()) {
        check(stat.size <= MAX_ARCHIVE, REFUSED);
        entries.push({ path, mode, type: 'file', size: stat.size, sha256: fileHash(local) });
      } else {
        check(stat.isSymbolicLink(), REFUSED);
        // POSIX symlink permission bits have no authority.
        entries.push({ path, mode: 0o777, type: 'symlink', target: readlinkSync(local) });
      }
    }
  }
  walk(root, '');
  return validateTree(entries.toSorted((a, b) => byCodeUnit(a.path, b.path)));
}

function validateProducer(producer, stamp) {
  exact(producer, ['repository', 'workflowSha', 'runId', 'runAttempt', 'buildId'], REFUSED);
  check(
    producer.repository === REPOSITORY &&
      producer.workflowSha === stamp.commitSha &&
      positive(producer.runId) &&
      producer.runAttempt === 1 &&
      producer.buildId === stamp.buildId &&
      matches(ID, stamp.buildId),
    REFUSED
  );
}

export function buildInventory(root, stamp, imageDigest, producer) {
  validateStamp(stamp);
  validateProducer(producer, stamp);
  check(matches(DIGEST, imageDigest), REFUSED);
  const projection = {
    version: 2,
    environment: stamp.environment,
    origin: stamp.origin,
    commitSha: stamp.commitSha,
    buildId: stamp.buildId,
    sourceImageDigest: imageDigest,
  };
  const all = collectTree(root);
  const existing = all.find(entry => entry.path === MANIFEST);
  check(!existing || existing.type === 'file', REFUSED);
  const tree = all.filter(entry => entry.path !== MANIFEST);
  check(
    tree.some(entry => entry.type === 'file'),
    REFUSED
  );
  const bytes = encode({
    version: 1,
    manifest: projection,
    configSha256: stamp.configSha256,
    producer,
    tree,
  });
  check(bytes.length <= MAX_INVENTORY, REFUSED);
  const buildDigest = `sha256:${sha256(bytes)}`;
  return {
    bytes,
    buildDigest,
    manifest: encode({ ...projection, vercelOutputDigest: buildDigest }),
  };
}

export function writeInventory(output, inventory, stamp, imageDigest, producer) {
  const root = runnerPath(output, REFUSED);
  const file = runnerPath(inventory, REFUSED);
  for (const name of ['static', 'static/.well-known']) {
    const directory = artifactPath(root, name, REFUSED);
    if (!lstatSync(directory, { throwIfNoEntry: false })) mkdirSync(directory);
    check(lstatSync(directory).isDirectory(), REFUSED);
  }
  const result = buildInventory(root, stamp, imageDigest, producer);
  writeFileSync(artifactPath(root, MANIFEST, REFUSED), result.manifest, {
    flag: 'wx',
    mode: 0o644,
  });
  writeFileSync(file, result.bytes, { flag: 'wx', mode: 0o600 });
  return result;
}

export function verifyInventory(output, inventory, stamp, imageDigest, producer) {
  const root = runnerPath(output, REFUSED);
  const bytes = readBounded(runnerPath(inventory, REFUSED), MAX_INVENTORY);
  parseBytes(bytes, 'OUTPUT_INVENTORY', MAX_INVENTORY);
  const result = buildInventory(root, stamp, imageDigest, producer);
  check(bytes.equals(result.bytes), REFUSED);
  const manifest = artifactPath(root, MANIFEST, REFUSED);
  check(readBounded(manifest, 4096).equals(result.manifest), REFUSED);
  return result;
}

export function inventoryRequest(file) {
  const request = parseBytes(readBounded(runnerPath(file, REFUSED), 16_384), 'OUTPUT_REQUEST');
  exact(request, ['stamp', 'imageDigest', 'producer'], REFUSED);
  check(
    matches(COMMIT, request.stamp?.commitSha) && matches(HEX, request.stamp?.configSha256),
    REFUSED
  );
  return request;
}
