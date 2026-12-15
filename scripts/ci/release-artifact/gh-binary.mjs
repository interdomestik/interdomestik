import { existsSync } from 'node:fs';
import { check } from '../release-identity/schema.mjs';

const GH_BINARIES = ['/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/usr/bin/gh'];

// Resolve the GitHub CLI from fixed locations instead of a PATH lookup.
export function ghBinary(refusal) {
  const binary = GH_BINARIES.find(candidate => existsSync(candidate));
  check(binary !== undefined, refusal);
  return binary;
}
