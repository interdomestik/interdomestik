import fs from 'node:fs';
import path from 'node:path';
import { compareCodeUnits } from './db-access-order.mjs';

export const SQL_SHARD_DIR = 'scripts/ci/sql-managed-objects.d';
const missingOrNonRegularShardCodes = new Set(['ENOENT', 'ELOOP', 'EISDIR', 'ENXIO']);
// Append continuations here. Directory contents never grant registry membership or a larger budget.
export const SQL_REGISTRY_FILES = Object.freeze([
  'scripts/ci/sql-managed-objects.json',
  `${SQL_SHARD_DIR}/0127.json`,
  `${SQL_SHARD_DIR}/0132.json`,
  `${SQL_SHARD_DIR}/0133.json`,
  `${SQL_SHARD_DIR}/0134.json`,
  `${SQL_SHARD_DIR}/0135.json`,
  `${SQL_SHARD_DIR}/0136.json`,
]);

function readShard(root, file) {
  const location = path.join(root, file);
  const message = `missing or non-regular SQL registry shard: ${file}`;
  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
  let fd;
  try {
    // Avoid waiting for a writer if a FIFO is substituted for a shard.
    fd = fs.openSync(location, O_RDONLY | (O_NOFOLLOW ?? 0) | (O_NONBLOCK ?? 0));
  } catch (error) {
    if (missingOrNonRegularShardCodes.has(error.code)) throw new Error(message);
    throw error;
  }
  try {
    const opened = fs.fstatSync(fd);
    if (!opened.isFile()) throw new Error(message);
    if (!O_NOFOLLOW) {
      const entry = fs.lstatSync(location, { throwIfNoEntry: false });
      if (!entry?.isFile() || entry.dev !== opened.dev || entry.ino !== opened.ino) {
        throw new Error(message);
      }
    }
    return fs.readFileSync(fd, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
}

export function loadSqlManagedObjects(root = path.resolve(import.meta.dirname, '../..')) {
  const directory = path.join(root, SQL_SHARD_DIR);
  if (!fs.lstatSync(directory, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`missing SQL registry shard directory: ${SQL_SHARD_DIR}`);
  }
  for (const name of fs.readdirSync(directory)) {
    if (!SQL_REGISTRY_FILES.includes(`${SQL_SHARD_DIR}/${name}`)) {
      throw new Error(`unlisted SQL registry shard: ${name}`);
    }
  }

  const keys = new Set();
  const shards = SQL_REGISTRY_FILES.map(file => {
    const shard = JSON.parse(readShard(root, file));
    if (!Array.isArray(shard?.objects)) throw new Error(`invalid SQL registry shard: ${file}`);
    let previous;
    for (const { key } of shard.objects) {
      if (typeof key !== 'string') throw new Error(`invalid registry key in ${file}`);
      if (keys.has(key)) throw new Error(`duplicate registry key ${key} in ${file}`);
      if (previous > key) throw new Error(`unsorted registry key ${key} in ${file}`);
      keys.add(key);
      previous = key;
    }
    return shard;
  });

  // A new key can precede a key in an older shard. Preserve the original global code-unit order
  // only after checking each input's order, so sorting cannot hide a misplaced entry.
  const objects = shards.flatMap(shard => shard.objects);
  objects.sort((a, b) => compareCodeUnits(a.key, b.key));
  return { ...shards[0], objects };
}
