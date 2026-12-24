import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { tenantSettings } from './schema/tenants';
import { readTenantAuthority, type TenantAuthority } from './tenant-authority';
import { withTenantAuthority } from './tenant-authority-context';

/**
 * The last runs of each scheduled job, one row per tenant and job in `tenant_settings`. The row is
 * state written by the jobs, not a setting: no screen reads or changes this category.
 */
export const SCHEDULED_JOB_RUN_CATEGORY = 'scheduled_job_runs';

const MAX_CAUSES = 10;

export type ScheduledJobRunState = Readonly<{
  jobId: string;
  lastRunAt: string;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  /** Codes only: never an address, a name or a provider answer. */
  lastFailureCauses: readonly string[];
}>;

/**
 * Records one finished run of a job for one tenant, at the database clock. No cause means that
 * every item of the run succeeded; only such a run moves the last success. Only scheduled work may
 * write it, for its own tenant.
 */
export async function recordScheduledJobRun(
  authority: TenantAuthority,
  jobId: string,
  causes: readonly string[]
): Promise<void> {
  const { tenantId, accessTenantId, purpose, principal } = readTenantAuthority(authority);
  if (purpose !== 'scheduled-work' || principal !== null || tenantId !== accessTenantId) {
    throw new Error('Only scheduled work records a scheduled run');
  }
  const failure = JSON.stringify([...new Set(causes)].slice(0, MAX_CAUSES));
  const run =
    causes.length === 0
      ? sql`jsonb_build_object('lastRunAt', statement_timestamp(), 'lastSuccessAt', statement_timestamp())`
      : sql`jsonb_build_object('lastRunAt', statement_timestamp(), 'lastFailureAt', statement_timestamp(), 'lastFailureCauses', ${failure}::jsonb)`;
  await withTenantAuthority(authority, tx =>
    tx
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
        set: { value: sql`${tenantSettings.value} || excluded.value`, updatedAt: new Date() },
      })
  );
}

function optionalTime(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value === 'string' && Number.isFinite(Date.parse(value))) {
    return new Date(value).toISOString();
  }
  throw new Error('Malformed scheduled job run');
}

function parseRun(jobId: string, value: Record<string, unknown>): ScheduledJobRunState {
  const lastRunAt = optionalTime(value.lastRunAt);
  const causes = value.lastFailureCauses ?? [];
  if (
    lastRunAt === null ||
    !Array.isArray(causes) ||
    !causes.every(cause => typeof cause === 'string')
  ) {
    throw new Error('Malformed scheduled job run');
  }
  return {
    jobId,
    lastRunAt,
    lastSuccessAt: optionalTime(value.lastSuccessAt),
    lastFailureAt: optionalTime(value.lastFailureAt),
    lastFailureCauses: causes,
  };
}

/** The recorded runs of the authority's tenant. A job without a row has never finished a run. */
export async function readScheduledJobRuns(
  authority: TenantAuthority
): Promise<ScheduledJobRunState[]> {
  const { accessTenantId } = readTenantAuthority(authority);
  const rows = await withTenantAuthority(authority, tx =>
    tx
      .select({ jobId: tenantSettings.key, value: tenantSettings.value })
      .from(tenantSettings)
      .where(
        and(
          eq(tenantSettings.tenantId, accessTenantId),
          eq(tenantSettings.category, SCHEDULED_JOB_RUN_CATEGORY)
        )
      )
      .orderBy(tenantSettings.key)
  );
  return rows.map(row => parseRun(row.jobId, row.value));
}
