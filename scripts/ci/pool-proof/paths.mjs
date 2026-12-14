import { lstatSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, resolve, sep } from 'node:path';
import { resolveReleasePath } from '../../../packages/database/src/release-migration-path.mts';

// A receipt or a new worktree may not exist yet. Confine its existing parent
// with the release path guard and never follow a link at the final component.
export function confinedPath(root, input) {
  const candidate = resolve(root, input);
  const parent = resolveReleasePath(root, dirname(candidate));
  const path = resolve(parent, basename(candidate));
  if (
    !path.startsWith(parent + sep) ||
    lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()
  )
    throw new Error('pool-proof: invalid output path');
  return path;
}

// The supervisor and browser runner create private, direct children of tmpdir.
export function proofPath(dir, name) {
  const folder = resolveReleasePath(tmpdir(), dir, { noSymlink: true });
  if (
    dirname(folder) !== realpathSync.native(tmpdir()) ||
    !/^(?:restricted-|pool-proof-|f1-browser-)/u.test(basename(folder))
  )
    throw new Error('pool-proof: invalid proof directory');
  return confinedPath(folder, name);
}
