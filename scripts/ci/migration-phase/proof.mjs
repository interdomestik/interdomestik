import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs, { constants, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { resolveReleasePath } from '../../../packages/database/src/release-migration-path.mts';

export const HEX = /^[a-f0-9]{64}$/u;
export const COMMIT = /^[a-f0-9]{40}$/u;
export const DIGEST = /^sha256:[a-f0-9]{64}$/u;
export const ID = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/u;
export const DEPLOY_HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/u;
export const DEPLOY_ID = /^dpl_[a-zA-Z0-9]{1,64}$/u;
const MAX_AGE_MS = 10 * 60_000;
const NAMESPACE = 'release-phase@interdomestik.com';
const SIGNER = 'release-owner';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const matches = (expression, value) => typeof value === 'string' && expression.test(value);
export const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// A FIFO must not block open. Check and read the same descriptor, with one byte of headroom
// to detect growth after fstat even when the OS returns several short reads.
function readRegularFile(path, limit) {
  const fd = fs.openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size === 0 || stat.size > limit) throw new Error('Invalid file');
    const bytes = Buffer.alloc(limit + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const count = fs.readSync(fd, bytes, offset, bytes.length - offset);
      if (count === 0) break;
      offset += count;
    }
    if (offset !== stat.size || offset > limit) throw new Error('Invalid length');
    return bytes.subarray(0, offset);
  } finally {
    fs.closeSync(fd);
  }
}

export function resolveProofPath(root, file, label, extension = '.json') {
  try {
    const path = resolveReleasePath(root, file);
    const suffix = extname(path);
    if (suffix !== extension && !(label === 'MANIFEST' && suffix === ''))
      throw new Error('RELEASE_PATH_REJECTED');
    return path;
  } catch (error) {
    if (error?.message === 'RELEASE_PATH_REJECTED') throw error;
    throw new Error(`${label}_MISSING_OR_SIZE`);
  }
}

export function readBytes(root, file, label, limit = 16_384, extension = '.json') {
  const path = resolveProofPath(root, file, label, extension);
  try {
    return readRegularFile(path, limit);
  } catch {
    throw new Error(`${label}_MISSING_OR_SIZE`);
  }
}

export function readObject(raw, label) {
  const decoded = raw.toString('utf8');
  let value;
  try {
    if (!Buffer.from(decoded).equals(raw)) throw new Error('Invalid UTF-8');
    value = JSON.parse(decoded);
  } catch {
    throw new Error(`${label}_JSON_INVALID`);
  }
  if (!object(value)) throw new Error(`${label}_SHAPE_INVALID`);
  return value;
}

export function verificationKey(root, file, expectedDigest) {
  const raw = readBytes(root, file, 'KEY', 4096, '.pub');
  const key = /^sk-ssh-ed25519@openssh\.com ([A-Za-z0-9+/=]+)(?: [\x20-\x7e]*)?\r?\n?$/u.exec(
    raw.toString('utf8')
  );
  if (digest(raw) !== expectedDigest || !key) throw new Error('KEY_PIN_MISMATCH');
  return `sk-ssh-ed25519@openssh.com ${key[1]}`;
}

export function authenticateDrainReceipt(raw, signature, key) {
  const dir = mkdtempSync(join(tmpdir(), 'release-phase-sshsig-'));
  try {
    const signers = join(dir, 'signers');
    const sig = join(dir, 'receipt.sig');
    writeFileSync(signers, `${SIGNER} namespaces="${NAMESPACE}" ${key}\n`, { mode: 0o600 });
    writeFileSync(sig, signature, { mode: 0o600 });
    const result = spawnSync(
      '/usr/bin/ssh-keygen',
      ['-Y', 'verify', '-f', signers, '-I', SIGNER, '-n', NAMESPACE, '-s', sig],
      { input: raw, env: { LANG: 'C' }, stdio: ['pipe', 'ignore', 'ignore'], timeout: 5000 }
    );
    if (result.error) throw new Error('RECEIPT_VERIFIER_UNAVAILABLE');
    if (result.status !== 0) throw new Error('RECEIPT_SIGNATURE_INVALID');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const receipt = readObject(raw, 'RECEIPT');
  if (!matches(HEX, receipt.attempt)) throw new Error('RECEIPT_SHAPE_INVALID');
  return receipt;
}

export function verifyDrainReceipt(receipt, binding, now = Date.now()) {
  if (
    receipt.version !== 1 ||
    !matches(HEX, receipt.manifestSha256) ||
    !object(receipt.deployment) ||
    !object(receipt.drain)
  )
    throw new Error('RECEIPT_SHAPE_INVALID');
  if (
    receipt.environment !== binding.environment ||
    receipt.manifestSha256 !== binding.manifestSha256 ||
    receipt.attempt !== binding.attempt
  )
    throw new Error('RECEIPT_BINDING_MISMATCH');

  const { deployment, drain, observedAt, expiresAt } = receipt;
  if (
    !matches(DEPLOY_ID, deployment.id) ||
    !matches(DEPLOY_HOST, deployment.hostname) ||
    !matches(DIGEST, deployment.imageDigest) ||
    !matches(DIGEST, deployment.buildDigest) ||
    !matches(ID, deployment.aliasUid) ||
    !Number.isSafeInteger(deployment.aliasUpdatedAt) ||
    deployment.aliasUpdatedAt <= 0
  )
    throw new Error('RECEIPT_DEPLOYMENT_INVALID');
  if (
    !matches(HEX, drain.evidenceSha256) ||
    !matches(ID, drain.fenceId) ||
    drain.outstandingWrites !== 0 ||
    drain.inFlightTransactions !== 0 ||
    drain.preparedTransactions !== 0 ||
    !['webEndpoints', 'workers', 'schedulers', 'queues'].every(
      key => Array.isArray(drain[key]) && drain[key].every(value => matches(ID, value))
    )
  )
    throw new Error('RECEIPT_DRAIN_INVALID');

  if (
    !Number.isSafeInteger(observedAt) ||
    !Number.isSafeInteger(expiresAt) ||
    observedAt < deployment.aliasUpdatedAt ||
    observedAt > now ||
    expiresAt <= now ||
    expiresAt - observedAt > MAX_AGE_MS
  )
    throw new Error('RECEIPT_EXPIRED');
  return { nonce: receipt.attempt, expiresAt, deployment };
}
