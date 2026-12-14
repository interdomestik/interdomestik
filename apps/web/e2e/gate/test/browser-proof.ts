import { writeFileSync } from 'node:fs';
import { proofPath } from '../../../../../scripts/ci/pool-proof/paths.mjs';

export function writeBrowserProof(
  dir: string | undefined,
  name: 'attempt.json' | 'completed',
  data: string
) {
  if (dir) writeFileSync(proofPath(dir, name), data, { flag: 'wx', mode: 0o600 });
}
