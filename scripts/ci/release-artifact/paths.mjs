import { lstatSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { confinedPath } from '../pool-proof/paths.mjs';

// The root comes from the caller's approved workspace, never from the candidate.
// Inventory needs the link itself. Inspection follows internal function and module links.
export function artifactPath(base, input, refusal, mode = 'plain') {
  if (!base || !input || input.split(path.sep).includes('..')) throw new Error(refusal);
  const declared = path.resolve(base);
  const canonicalRoot = realpathSync.native(declared);
  // A previously checked path may already use the physical spelling of the temp root.
  const root = input.startsWith(canonicalRoot + path.sep) ? canonicalRoot : declared;
  const candidate = path.resolve(root, input);
  if (!candidate.startsWith(root + path.sep)) throw new Error(refusal);

  let info;
  let physical;
  try {
    info = lstatSync(candidate, { throwIfNoEntry: false });
    // A new leaf has no realpath. Reuse the CI guard for its existing parent.
    physical = info ? realpathSync.native(candidate) : confinedPath(root, candidate);
  } catch (error) {
    throw new Error(refusal, { cause: error });
  }
  if (!physical.startsWith(canonicalRoot + path.sep)) throw new Error(refusal);
  if (mode === 'entry' && info?.isSymbolicLink()) return candidate;
  const expected = path.resolve(canonicalRoot, path.relative(root, candidate));
  if (mode !== 'follow' && physical !== expected) throw new Error(refusal);
  return physical;
}

export function runnerPath(input, refusal) {
  // Anchor CLI arguments at cwd, keeping any '..' segments visible to artifactPath.
  const file = input && !path.isAbsolute(input) ? process.cwd() + path.sep + input : input;
  return artifactPath(process.env.RUNNER_TEMP || tmpdir(), file, refusal);
}
