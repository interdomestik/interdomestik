// Readiness records: a file that is named on a command line is read and written in one folder only.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { trustedRunnerFile } from '../ci/trusted-runner-file.mjs';

/** Outside version control (.gitignore). */
export const RECORDS = fileURLToPath(new URL('../../tmp/readiness', import.meta.url));

/** The full path of a name inside the folder; a path that leaves it, also by a link, is refused. */
export function recordPath(name, folder = RECORDS) {
  const root = path.resolve(folder);
  const target = path.resolve(root, name);
  if (!target.startsWith(root + path.sep)) {
    throw new Error(`Only a file inside ${root} is accepted`);
  }
  mkdirSync(root, { recursive: true });
  return trustedRunnerFile(target, { runnerTemp: root });
}

export const readRecord = (name, folder) => readFileSync(recordPath(name, folder), 'utf8');

/** `flag` 'wx' refuses a record that exists. */
export function writeRecord(name, text, { flag = 'w', folder } = {}) {
  const target = recordPath(name, folder);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, text, { flag });
}
