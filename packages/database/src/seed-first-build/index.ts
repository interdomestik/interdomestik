import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { e2eEmail } from '../e2e-users';
import type { SeedGoldenDb } from '../seed-golden/types';
import { seedCleanupIdentities } from '../seed-utils/identity-cleanup';
import { buildWorkloadUsers } from '../seed-workload/user-fixtures';
import { CLAIM_VERSION, type BlockedDecision } from './codes';
import { checkWriterSession } from './session-checks';

export {
  classifyJournalBaseline,
  decideGoldenNoReset,
  ledgerSql,
  readPinnedRows,
} from './classify';
export {
  SeedRunFailure,
  type BaselineMiss,
  type FirstBuildDecision,
  type FirstBuildOutcome,
} from './codes';
export { readFirstBuildSchema } from './fingerprint';
export { readFirstBuildRelationInventory } from './session-checks';
export { firstBuildTargetRefusal } from './target-binding';

const checkout = fileURLToPath(new URL('../../../../', import.meta.url));
export type SeedTransaction = Parameters<Parameters<SeedGoldenDb['transaction']>[0]>[0];
export type FirstBuildClaim = Readonly<{ token: string; tx: SeedTransaction }>;

export function getGitSha(): string | null {
  try {
    const sha = execFileSync('/usr/bin/git', ['rev-parse', '--short', 'HEAD'], {
      cwd: checkout,
      encoding: 'utf8',
      env: { NODE_ENV: 'production', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' },
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5_000,
      killSignal: 'SIGKILL',
    }).trim();
    return /^[0-9a-f]{7,40}$/.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

export function isClaimContention(error: unknown) {
  for (let depth = 0; depth <= 3 && error && typeof error === 'object'; depth++) {
    const code = 'code' in error ? error.code : undefined;
    if (code === '40001' || code === '23505') return code;
    error = 'cause' in error ? error.cause : undefined;
  }
}

export async function lockFirstBuildClaim(
  tx: SeedTransaction,
  token: string,
  seedBaseTime: Date,
  claimedAt: string
): Promise<BlockedDecision['reason'] | undefined> {
  const reason = await checkWriterSession(tx);
  if (reason) return reason;
  const rows = await tx.execute(sql`
    select 1 from public.seed_meta
    where id = 1 and version = ${CLAIM_VERSION} and mode = 'golden' and run_by = ${token}
      and seed_base_time = ${seedBaseTime.toISOString()}::timestamp
      and run_at = ${claimedAt}::timestamp and git_sha is null
    for update
  `);
  if (rows.length !== 1) return 'first-build-incomplete';
}

export type AcceptanceSeedIdentity = {
  id: string;
  tenantId: string;
  email: string;
  legacyEmail?: string;
};

export function legalAcceptanceSeedIdentities() {
  const fullMembers = (['mk', 'ks'] as const).flatMap(country => {
    const goldenMemberCount = country === 'mk' ? 2 : 3;
    return Array.from({ length: 9 }, (_, offset) => {
      const number = offset + 1;
      const prefix = number <= goldenMemberCount ? 'golden' : 'full';
      const email = e2eEmail(`member.${country}.${number}`, 'full');
      return { id: `${prefix}_${country}_member_${number}`, tenantId: `tenant_${country}`, email };
    });
  });
  return [...seedCleanupIdentities(), ...buildWorkloadUsers(), ...fullMembers].map(identity => ({
    id: identity.id,
    tenantId: identity.tenantId,
    email: identity.email,
    legacyEmail: 'legacyEmail' in identity ? identity.legacyEmail : identity.email,
  }));
}
