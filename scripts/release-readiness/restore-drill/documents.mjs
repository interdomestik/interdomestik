// Restore drill: invented documents, their separate copy, and the escrow of configuration and keys.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const sign = (key, text) => createHmac('sha256', Buffer.from(key, 'hex')).update(text).digest();

export function createDocumentStore(root) {
  const live = path.join(root, 'documents-live');
  const copy = path.join(root, 'documents-copy');
  const restored = path.join(root, 'documents-restored');
  mkdirSync(live, { recursive: true });
  return {
    store(key) {
      const bytes = Buffer.concat([Buffer.from(`synthetic ${key}\n`), randomBytes(2_048)]);
      writeFileSync(path.join(live, key), bytes, { flag: 'wx' });
      return sha256(bytes);
    },
    copy: () => cpSync(live, copy, { recursive: true }),
    lose: () => rmSync(live, { recursive: true }),
    restore() {
      cpSync(copy, restored, { recursive: true });
      const names = readdirSync(restored);
      return Object.fromEntries(
        names.map(name => [name, sha256(readFileSync(path.join(restored, name)))])
      );
    },
  };
}

/** Synthetic keys and settings live in the escrow only; the running copy is lost with the server. */
export function createEscrow(root) {
  const file = path.join(root, 'escrow.json');
  const configuration = { tenant: 'tenant_mk', door: 'restore-drill.invalid', bucket: 'documents' };
  const key = randomBytes(32).toString('hex');
  writeFileSync(file, JSON.stringify({ configuration, key }), { mode: 0o600, flag: 'wx' });
  const message = JSON.stringify(configuration);
  const signature = sign(key, message);
  return {
    /** The key from the escrow still verifies what was signed before the incident. */
    restore() {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      return (
        JSON.stringify(saved.configuration) === message &&
        timingSafeEqual(sign(saved.key, message), signature)
      );
    },
  };
}
