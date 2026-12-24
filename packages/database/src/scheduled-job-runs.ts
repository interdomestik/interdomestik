import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { tenantSettings } from './schema/tenants';
import type { TenantTransaction } from './tenant';
import { readTenantAuthority, type TenantAuthority } from './tenant-authority';

/**
 * The last runs of each scheduled job, one row per tenant and job in `tenant_settings`. The row is
 * state written by the jobs, not a setting: no screen reads or changes this category.
 */
export const SCHEDULED_JOB_RUN_CATEGORY = 'scheduled_job_runs';

const MAX_CAUSES = 10;

/**
 * Every cause a run may store. A new job adds its codes here; anything else is stored as
 * `unknown`, so no name, address or provider text can reach the row.
 */
const KNOWN_CAUSES: ReadonlySet<string> = new Set([
  // The run itself.
  ...['budget_exhausted', 'database_error', 'outcome_not_stored', 'unexpected_error'],
  // Sending: the recipient, the provider and the delivery record.
  ...['email_failed', 'email_suppressed', 'email_unconfigured', 'expiry_operational_failure'],
  ...['facts_unavailable', 'lease_expired', 'lease_lost', 'missing_vapid', 'needs_reconciliation'],
  ...['authorization_exists', 'gate_closed', 'period_unavailable', 'provider_failed'],
  ...['push_failed', 'push_unknown', 'recipient_changed', 'recipient_locale_unavailable'],
  ...['recipient_missing', 'recipient_unverified', 'render_failed', 'resend_ambiguous'],
  ...['resend_pre_acceptance', 'resend_rejected', 'resend_unknown', 'smtp_ambiguous'],
  ...['smtp_pre_acceptance', 'subscription_gone', 'tenant_without_origin', 'timeout'],
  ...['transport_deadline_elapsed', 'transport_unavailable'],
  // Steps of the company membership job.
  ...['provisioning', 'handovers', 'cache', 'producers', 'retention', 'mail'],
  // The forecast job.
  ...['incomplete_result', 'items_failed', 'version_conflict'],
]);

export type ScheduledJobRunState = Readonly<{
  jobId: string;
  lastRunAt: string;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  /** Codes of the fixed list above only. */
  lastFailureCauses: readonly string[];
}>;

/**
 * Records one finished run of a job for one tenant, at the database clock. No cause means that
 * every item of the run succeeded; only such a run moves the last success. Only scheduled work may
 * write it, for its own tenant, inside the transaction the caller opened with this authority.
 *
 * The time of a repeated write is taken after the row lock, and a stored time never goes back: a
 * run that waited for another one cannot replace its later time.
 */
export async function recordScheduledJobRun(
  tx: TenantTransaction,
  authority: TenantAuthority,
  jobId: string,
  causes: readonly string[]
): Promise<void> {
  const { tenantId, accessTenantId, purpose, principal } = readTenantAuthority(authority);
  if (purpose !== 'scheduled-work' || principal !== null || tenantId !== accessTenantId) {
    throw new Error('Only scheduled work records a scheduled run');
  }
  const codes = causes.map(cause => (KNOWN_CAUSES.has(cause) ? cause : 'unknown'));
  const failure = JSON.stringify([...new Set(codes)].slice(0, MAX_CAUSES));
  const run =
    causes.length === 0
      ? sql`jsonb_build_object('lastSuccessAt', clock_timestamp())`
      : sql`jsonb_build_object('lastFailureAt', clock_timestamp(), 'lastFailureCauses', ${failure}::jsonb)`;
  const time = causes.length === 0 ? sql`'lastSuccessAt'` : sql`'lastFailureAt'`;
  const stored = tenantSettings.value;
  await tx
    .insert(tenantSettings)
    .values({
      id: randomUUID(),
      tenantId,
      category: SCHEDULED_JOB_RUN_CATEGORY,
      key: jobId,
      value: run,
    })
    .onConflictDoUpdate({
      target: [tenantSettings.tenantId, tenantSettings.category, tenantSettings.key],
      set: { value: sql`${stored} || ${run}`, updatedAt: new Date() },
      setWhere: sql`coalesce((${stored} ->> ${time})::timestamptz <= clock_timestamp(), true)`,
    });
}

const byTime = (a: string, b: string) => Date.parse(a) - Date.parse(b);

function optionalTime(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value === 'string' && Number.isFinite(Date.parse(value))) {
    return new Date(value).toISOString();
  }
  throw new Error('Malformed scheduled job run');
}

function parseRun(jobId: string, value: Record<string, unknown>): ScheduledJobRunState {
  const lastSuccessAt = optionalTime(value.lastSuccessAt);
  const lastFailureAt = optionalTime(value.lastFailureAt);
  const lastRunAt = [lastSuccessAt, lastFailureAt]
    .filter(time => time !== null)
    .sort(byTime)
    .at(-1);
  const causes = value.lastFailureCauses ?? [];
  if (
    lastRunAt === undefined ||
    !Array.isArray(causes) ||
    !causes.every(cause => typeof cause === 'string')
  ) {
    throw new Error('Malformed scheduled job run');
  }
  return { jobId, lastRunAt, lastSuccessAt, lastFailureAt, lastFailureCauses: causes };
}

/** The recorded runs of the authority's tenant. A job without a row has never finished a run. */
export async function readScheduledJobRuns(
  tx: TenantTransaction,
  authority: TenantAuthority
): Promise<ScheduledJobRunState[]> {
  const { accessTenantId } = readTenantAuthority(authority);
  const rows = await tx
    .select({ jobId: tenantSettings.key, value: tenantSettings.value })
    .from(tenantSettings)
    .where(
      and(
        eq(tenantSettings.tenantId, accessTenantId),
        eq(tenantSettings.category, SCHEDULED_JOB_RUN_CATEGORY)
      )
    )
    .orderBy(tenantSettings.key);
  return rows.map(row => parseRun(row.jobId, row.value));
}
