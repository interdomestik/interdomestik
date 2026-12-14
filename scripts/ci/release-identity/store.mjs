import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { ID, matches, readBytes } from '../migration-phase/proof.mjs';
import { resolveReleasePath } from '../../../packages/database/src/release-migration-path.mts';
import { fail } from './errors.mjs';
import { checkDirectory } from './journal.mjs';
import { DOOR, ENVIRONMENTS, check, exact } from './schema.mjs';
import { canonical, parseBytes } from './strict-json.mjs';

const MAX_IDENTITY_BYTES = 1024;

// One store per (environment, door), on a single-host local filesystem:
//   identity.json  owner-created identity of the store (storeId, door, environment)
//   lock           stable lock inode, created once, never unlinked or replaced
//   journal/       append-only entries (N.begin, N.end)
//   spent/         independent spent-nonce directory (reserveAttempt)
// The owner creates a store once, outside any runner; a runner never creates or repairs one.
export function initStore(root, directory, identity) {
  mkdirSync(directory, { mode: 0o700 });
  const store = resolveReleasePath(root, directory);
  for (const sub of ['journal', 'spent']) mkdirSync(join(store, sub), { mode: 0o700 });
  const files = [
    ['lock', ''],
    ['identity.json', canonical({ version: 1, ...identity })],
  ];
  for (const [name, body] of files) {
    const fd = openSync(join(store, name), 'wx', 0o600);
    if (body) writeSync(fd, body);
    closeSync(fd);
  }
  return store;
}

function resolveStore(root, directory) {
  try {
    return resolveReleasePath(root, directory, { noSymlink: true });
  } catch {
    return fail('STORE_REJECTED');
  }
}

function readIdentity(root, store) {
  const raw = readBytes(root, join(store, 'identity.json'), 'STORE_IDENTITY', MAX_IDENTITY_BYTES);
  const identity = parseBytes(raw, 'STORE_IDENTITY', MAX_IDENTITY_BYTES);
  const code = 'STORE_IDENTITY_INVALID';
  exact(identity, ['version', 'storeId', 'door', 'environment'], code);
  check(identity.version === 1 && matches(ID, identity.storeId), code);
  check(matches(DOOR, identity.door) && ENVIRONMENTS.includes(identity.environment), code);
  return identity;
}

// The bounded identity of a store, read without validating its layout. It lets the door classify a
// store (scratch or hosted) before any signature verification, for every action.
export function peekStoreIdentity(root, directory) {
  return readIdentity(root, resolveStore(root, directory));
}

export function openStore(root, directory) {
  const store = resolveStore(root, directory);
  const paths = {
    directory: store,
    journal: join(store, 'journal'),
    spent: join(store, 'spent'),
    lock: join(store, 'lock'),
  };
  for (const dir of [store, paths.journal, paths.spent]) checkDirectory(dir);
  const identity = readIdentity(root, store);
  return { ...paths, identity };
}
