import { sha256Hex } from './verify-machine-marker.mjs';

export const M4_HOSTED_LANE = 'm4-pr-verify';
export const M4_HOSTED_SCRIPT = 'pr:verify:m4';
export const M4_HOSTED_PROFILE = 'm4-jobs-api-v1';
export const M4_HOSTED_CHAIN = [
  `node scripts/ci/verify-machine.mjs begin ${M4_HOSTED_LANE}`,
  'pnpm repo:size:check',
  'pnpm test:ci:contracts:parallel',
  'pnpm check:e2e-contracts',
  'pnpm lint:production-warnings',
  'pnpm db:migrations:check-journal',
  'pnpm check:tenant-guard',
  'pnpm check:architecture-boundaries',
  'node scripts/run-with-default-db-url.mjs pnpm e2e:gate',
  'node scripts/run-with-default-db-url.mjs pnpm e2e:smoke',
  `node scripts/ci/verify-machine.mjs stamp ${M4_HOSTED_LANE}`,
].join(' && ');
export const M4_HOSTED_MANIFEST = sha256Hex(
  JSON.stringify({ profile: M4_HOSTED_PROFILE, lane: M4_HOSTED_LANE, chain: M4_HOSTED_CHAIN })
);

/** The merge checker binds these Git facts to its current PR and hosted evidence. */
export function m4ProfileState(lane, repoRoot, exec) {
  if (lane !== M4_HOSTED_LANE) return undefined;
  const tree = exec('git', ['rev-parse', 'HEAD^{tree}'], repoRoot);
  const base = exec('git', ['rev-parse', 'refs/remotes/origin/main'], repoRoot);
  if (![tree, base].every(value => /^[0-9a-f]{40}$/u.test(value))) {
    throw new Error('M4 profile requires a readable tree and origin/main');
  }
  return { id: M4_HOSTED_PROFILE, manifest: M4_HOSTED_MANIFEST, tree, base };
}

export function m4ProfileErrors(lane, repoRoot, exec, recorded) {
  if (lane !== M4_HOSTED_LANE) return [];
  try {
    const current = m4ProfileState(lane, repoRoot, exec);
    if (JSON.stringify(current) === JSON.stringify(recorded)) return [];
  } catch {
    return ['the M4 profile tree and base could not be read'];
  }
  return ['the M4 profile, tree or base changed during the run'];
}
