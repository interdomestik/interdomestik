import { lstatSync, mkdtempSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';

const RUN_PREFIX = 'interdomestik-code-login-';
const RUN_NAME = /^interdomestik-code-login-[a-zA-Z\d]{6}$/u;
const MODES = ['open-regression', 'closed', 'absent'];
const SEGMENT = /^[a-zA-Z\d_-][a-zA-Z\d_.-]*$/u;

function refuse() {
  throw new Error('Code-login proof path was refused.');
}

function temporaryRoot() {
  const root = realpathSync('/tmp');
  const stat = lstatSync(root);
  if (!stat.isDirectory() || stat.uid !== 0 || (stat.mode & 0o1000) === 0) refuse();
  return root;
}

function requirePrivateDirectory(file) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o7777) !== 0o700)
    refuse();
}

export function createCodeLoginProofRoot() {
  const root = mkdtempSync(path.join(temporaryRoot(), RUN_PREFIX));
  requirePrivateDirectory(root);
  return root;
}

function pathKindMatches(stat, kind) {
  if (stat.uid !== process.getuid() || (stat.mode & 0o022) !== 0) return false;
  return kind === 'directory' ? stat.isDirectory() : stat.isFile() && stat.nlink === 1;
}

function checkedDescendant(root, directory, kind, parts) {
  if (!parts.length || parts.some(part => typeof part !== 'string' || !SEGMENT.test(part)))
    refuse();

  requirePrivateDirectory(root);
  requirePrivateDirectory(directory);
  let target = directory;
  for (const [index, part] of parts.entries()) {
    target = path.join(target, part);
    const stat = lstatSync(target, { throwIfNoEntry: false });
    const expected = index === parts.length - 1 ? kind : 'directory';
    if (stat && !pathKindMatches(stat, expected)) refuse();
  }
  return target;
}

export function codeLoginProofPaths(
  requested = process.env.INTERDOMESTIK_CODE_LOGIN_PROOF_DIRECTORY
) {
  if (requested === undefined) return undefined;
  if (
    typeof requested !== 'string' ||
    !path.isAbsolute(requested) ||
    path.normalize(requested) !== requested
  )
    refuse();

  const temporary = temporaryRoot();
  const [wantedRun, wantedMode, ...extra] = path.relative(temporary, requested).split(path.sep);
  const mode = MODES.find(known => known === wantedMode);
  if (!mode || !RUN_NAME.test(wantedRun) || extra.length) refuse();

  // Use the environment only to select a real child of the trusted temporary root.
  const entry = readdirSync(temporary, { withFileTypes: true }).find(
    item => item.name === wantedRun && item.isDirectory()
  );
  if (!entry) refuse();
  const root = path.join(temporary, entry.name);
  const directory = path.join(root, mode);
  if (directory !== requested) refuse();
  requirePrivateDirectory(root);
  requirePrivateDirectory(directory);

  return {
    directory,
    mode,
    /** @param {...string} parts */
    file: (...parts) => checkedDescendant(root, directory, 'file', parts),
    /** @param {...string} parts */
    subdirectory: (...parts) => checkedDescendant(root, directory, 'directory', parts),
  };
}
