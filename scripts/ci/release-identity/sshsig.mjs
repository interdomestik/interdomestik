import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fail } from './errors.mjs';
import { MAX_SIGNATURE_BYTES, MAX_SIGNED_BYTES } from './schema.mjs';

// Two fixed purposes, two fixed namespaces. A signature made for one is never accepted for the
// other, and neither is the v1 drain receipt namespace of migration-phase.
export const ENVELOPE_NAMESPACE = 'release-phase@interdomestik.com';
export const DOOR_NAMESPACE = 'release-door@interdomestik.com';
const PURPOSES = Object.freeze({ envelope: ENVELOPE_NAMESPACE, door: DOOR_NAMESPACE });
const SIGNER = 'release-owner';
const KEY = /^sk-ssh-ed25519@openssh\.com [A-Za-z0-9+/=]+$/u;
const ARMOR = /^-----BEGIN SSH SIGNATURE-----\n[A-Za-z0-9+/=\n]+-----END SSH SIGNATURE-----\n?$/u;

function verify(purpose, raw, signature, key) {
  const namespace = PURPOSES[purpose];
  if (!namespace) return fail('SIGNATURE_PURPOSE_UNKNOWN');
  if (typeof key !== 'string' || !KEY.test(key)) return fail('KEY_PIN_MISMATCH');
  if (!Buffer.isBuffer(raw) || raw.length === 0 || raw.length > MAX_SIGNED_BYTES)
    return fail('SIGNED_BYTES_MISSING_OR_SIZE');
  if (
    !Buffer.isBuffer(signature) ||
    signature.length === 0 ||
    signature.length > MAX_SIGNATURE_BYTES
  )
    return fail('SIGNATURE_MISSING_OR_SIZE');
  if (!ARMOR.test(signature.toString('latin1'))) return fail('SIGNATURE_SHAPE_INVALID');
  const dir = mkdtempSync(join(tmpdir(), 'release-identity-sshsig-'));
  try {
    const signers = join(dir, 'signers');
    const sig = join(dir, 'message.sig');
    writeFileSync(signers, `${SIGNER} namespaces="${namespace}" ${key}\n`, { mode: 0o600 });
    writeFileSync(sig, signature, { mode: 0o600 });
    const result = spawnSync(
      '/usr/bin/ssh-keygen',
      ['-Y', 'verify', '-f', signers, '-I', SIGNER, '-n', namespace, '-s', sig],
      { input: raw, env: { LANG: 'C' }, stdio: ['pipe', 'ignore', 'ignore'], timeout: 5000 }
    );
    if (result.error) return fail('SIGNATURE_VERIFIER_UNAVAILABLE');
    if (result.status !== 0) return fail('SIGNATURE_INVALID');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return undefined;
}

export const verifyEnvelopeSignature = (raw, signature, key) =>
  verify('envelope', raw, signature, key);
export const verifyDoorRecordSignature = (raw, signature, key) =>
  verify('door', raw, signature, key);
