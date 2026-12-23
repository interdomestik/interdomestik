import { noticeToday } from './notice-day';
import {
  planPeriodNotices,
  type NoticeObligation,
  type NoticeSource,
  type NoticeSourceRef,
  type PlannedPeriodNotice,
} from './period-plan';

/**
 * Once a day, in the civil time zone the notice day is defined in. A missed day is made good by
 * the next run, because a notice stays due through the last covered day.
 */
export const RENEWAL_NOTICE_SCHEDULE = {
  id: 'membership-renewal-notices',
  cron: 'TZ=Europe/Skopje 0 9 * * *',
} as const;

/** What the scheduled job needs from its adapters. A port reports a failure by throwing. */
export interface RenewalNoticeSchedulePorts {
  /** The database clock, never the process clock. */
  databaseNow(): Promise<Date>;
  listTenants(): Promise<readonly string[]>;
  /** Looks up held notices and records proven acceptance. Never sends. */
  recoverHeld(tenantId: string): Promise<void>;
  isEnabled(tenantId: string): Promise<boolean>;
  /** Every source, never-activated members included, and every notice row it could collide with. */
  readFacts(
    tenantId: string,
    today: string
  ): Promise<Readonly<{ sources: readonly NoticeSource[]; existing: readonly NoticeObligation[] }>>;
  /**
   * Inserts under the unique key (tenant, member, last covered day, not skipped), ignores a
   * conflict and returns the number of rows inserted. This key, not the plan, decides a race.
   */
  enqueue(tenantId: string, planned: readonly PlannedPeriodNotice[]): Promise<number>;
  /** Delivers due notices through the lease worker, which checks the switch and cover again. */
  deliver(tenantId: string): Promise<void>;
}

export type ScheduleFailure = Readonly<{
  step: 'recover' | 'switch' | 'queue' | 'deliver';
  /** Set when one source was rejected; the other sources were still queued. */
  source?: NoticeSourceRef;
  /** Set when an unreadable existing notice blocked one member; the others were still queued. */
  memberUserId?: string;
  /** The thrown error or the rejection code. The caller stores it without personal data. */
  cause: unknown;
}>;

export type TenantScheduleResult = Readonly<{
  tenantId: string;
  disabled: boolean;
  queued: number;
  failures: readonly ScheduleFailure[];
}>;

/** `ok` is false after any failure: the job must then record the causes and not answer success. */
export type ScheduleResult = Readonly<{
  ok: boolean;
  today: string;
  tenants: readonly TenantScheduleResult[];
}>;

async function runTenant(
  ports: RenewalNoticeSchedulePorts,
  tenantId: string,
  today: string
): Promise<TenantScheduleResult> {
  const failures: ScheduleFailure[] = [];
  async function attempt<T>(step: ScheduleFailure['step'], work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      failures.push({ step, cause: error });
      return undefined;
    }
  }

  await attempt('recover', () => ports.recoverHeld(tenantId));
  const enabled = await attempt('switch', () => ports.isEnabled(tenantId));
  if (enabled !== true) return { tenantId, disabled: enabled === false, queued: 0, failures };

  const queued = await attempt('queue', async () => {
    const facts = await ports.readFacts(tenantId, today);
    const { planned, rejected, blocked } = planPeriodNotices({ ...facts, tenantId, today });
    for (const { source, code } of rejected) failures.push({ step: 'queue', source, cause: code });
    for (const { memberUserId, code } of blocked) {
      failures.push({ step: 'queue', memberUserId, cause: code });
    }
    return planned.length === 0 ? 0 : ports.enqueue(tenantId, planned);
  });
  await attempt('deliver', () => ports.deliver(tenantId));
  return { tenantId, disabled: false, queued: queued ?? 0, failures };
}

/**
 * One scheduled run: for each tenant in turn recover, then queue, then deliver. One failed step or
 * tenant never stops the others. Without the tenant list or a database day nothing runs.
 */
export async function runRenewalNoticeSchedule(
  ports: RenewalNoticeSchedulePorts
): Promise<ScheduleResult> {
  const today = noticeToday(await ports.databaseNow());
  const tenantIds = [...new Set(await ports.listTenants())];
  // Each tenant starts only after the one before it is finished.
  const tenants = await tenantIds.reduce<Promise<readonly TenantScheduleResult[]>>(
    (previous, tenantId) =>
      previous.then(async done => [...done, await runTenant(ports, tenantId, today)]),
    Promise.resolve([])
  );
  return { ok: tenants.every(tenant => tenant.failures.length === 0), today, tenants };
}
