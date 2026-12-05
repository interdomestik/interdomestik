import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAdminConnectionConfig } from './admin-connection-config';
import {
  type AdminConnectionAuthority,
  withPreflightedPg17AdminConnection,
} from './admin-connection-preflight';
import { readReleaseJournal } from './release-migration-journal';
import { runPg17FreshReleaseOnSession } from './staging-pg17-fresh-release';

const DATABASE_PACKAGE = join(dirname(fileURLToPath(import.meta.url)), '../');
const DRIZZLE = join(DATABASE_PACKAGE, 'drizzle');
const SUPABASE_REF = /^[a-z0-9]{20}$/u;

export type StagingPg17TargetPolicy = Readonly<{
  approvedRef: string;
  productionRef: string;
  legacyStagingRef: string;
  currentPreviewRef: string;
  connectionAuthority: AdminConnectionAuthority;
}>;

type StagingPg17Request = Readonly<{
  requestedRef: string;
  databaseUrl: string;
  caPemBase64: string;
  signal: AbortSignal;
}>;

function failure(code: string) {
  return { ok: false as const, error: { code } };
}

function exactTargetApproved(ref: string, policy: StagingPg17TargetPolicy) {
  const denied = [policy.productionRef, policy.legacyStagingRef, policy.currentPreviewRef];
  return (
    SUPABASE_REF.test(ref) &&
    ref === policy.approvedRef &&
    denied.every(value => SUPABASE_REF.test(value)) &&
    !denied.includes(ref)
  );
}

/** The protected release workflow supplies the target policy independently of the request and DSN. */
export async function runStagingPg17FreshRelease(
  request: StagingPg17Request,
  targetPolicy: StagingPg17TargetPolicy
) {
  if (!exactTargetApproved(request.requestedRef, targetPolicy))
    return failure('STAGING_PG17_TARGET_REJECTED');
  const authority = targetPolicy.connectionAuthority;
  if (
    authority.environmentClass !== 'supabase_direct' ||
    authority.expectedRolsuper ||
    !authority.expectedRolbypassrls
  )
    return failure('STAGING_PG17_AUTHORITY_REJECTED');

  const env = {
    DATABASE_URL: request.databaseUrl,
    DATABASE_ADMIN_CA_PEM_BASE64: request.caPemBase64,
  };
  const now = Date.now();
  const resolved = resolveAdminConnectionConfig(env, now);
  if (!resolved.ok) return failure('STAGING_PG17_CONFIG_REJECTED');
  const { host, username, database } = resolved.config.toPostgresOptions();
  if (
    host !== `db.${request.requestedRef}.supabase.co` ||
    username !== 'postgres' ||
    database !== 'postgres'
  )
    return failure('STAGING_PG17_ENDPOINT_REJECTED');

  let journal;
  try {
    journal = readReleaseJournal(DRIZZLE, join(DRIZZLE, 'contract-phases.json'), {
      candidateRoot: DATABASE_PACKAGE,
      policyRoot: DATABASE_PACKAGE,
    });
  } catch {
    return failure('STAGING_PG17_JOURNAL_REJECTED');
  }

  let started = false;
  let outcome: Awaited<ReturnType<typeof runPg17FreshReleaseOnSession>> | undefined;
  const preflight = await withPreflightedPg17AdminConnection(
    env,
    now,
    request.signal,
    authority,
    async (sql, signal) => {
      started = true;
      outcome = await runPg17FreshReleaseOnSession(sql, journal, signal, true);
    }
  );
  if (!preflight.ok) {
    const code = started ? 'STAGING_PG17_RECONCILE_REQUIRED' : preflight.error.code;
    return failure(code);
  }
  if (!outcome) return failure('STAGING_PG17_RECONCILE_REQUIRED');
  return { ok: true as const, summary: outcome };
}
