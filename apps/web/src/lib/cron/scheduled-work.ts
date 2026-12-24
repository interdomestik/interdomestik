import { RENEWAL_NOTICE_SCHEDULE } from '@interdomestik/domain-membership-billing/renewal-notices/schedule';

/**
 * The registry of scheduled work (R-11): one entry per job, under the id its runs are recorded
 * with. `scheduled-jobs.ts` lists the technical entry points; each open one belongs to one job here.
 */
export type ScheduledWork = Readonly<{
  /** `scheduled`: a served timer runs it. `dormant`: declared, and nothing starts it. */
  state: 'scheduled' | 'dormant';
  /** The one mechanism that runs the job by its schedule. A second one must stay off. */
  mechanism: 'inngest' | 'cron-route';
  /** The schedule in force, or the intended one of a dormant job; a `TZ=` prefix names its zone. */
  schedule: string;
  /** Inngest function ids and cron paths that can start the job. */
  entries: readonly string[];
  /** What a person must do to switch a dormant job on. */
  activation?: string;
  /**
   * For a job that sends: the real-database tests of the four delivery cases (R-11). A sending job
   * without them must stay dormant. `null` when the job sends nothing.
   */
  deliveryProof: readonly string[] | null;
}>;

const BILLING = 'packages/domain-membership-billing/src';

export const scheduledWork = Object.freeze({
  'notification-deliveries': {
    state: 'scheduled',
    mechanism: 'inngest',
    schedule: '*/5 * * * *',
    entries: ['notification-deliveries', '/api/cron/notifications'],
    deliveryProof: ['packages/database/test/wp11-notification-consumer-rls.test.ts'],
  },
  [RENEWAL_NOTICE_SCHEDULE.id]: {
    state: 'dormant',
    mechanism: 'inngest',
    schedule: RENEWAL_NOTICE_SCHEDULE.cron,
    entries: [RENEWAL_NOTICE_SCHEDULE.id],
    activation:
      'WP-15: serve membershipRenewalNotices in inngestFunctions, sync the app, then open the ' +
      'tenant switch communications/membership_renewal_notice.',
    deliveryProof: [
      `${BILLING}/renewal-notices/renewal-notices.redelivery.rls.test.ts`,
      `${BILLING}/renewal-notices/renewal-notices.limit.rls.test.ts`,
      `${BILLING}/renewal-notices/renewal-notices.switch.rls.test.ts`,
      `${BILLING}/renewal-notices/renewal-notices.concurrency.rls.test.ts`,
    ],
  },
  'company-memberships': {
    state: 'dormant',
    mechanism: 'cron-route',
    // Hourly steps run in the first five minutes of an hour (isHourlyPass).
    schedule: '*/5 * * * *',
    entries: ['/api/cron/sponsors'],
    activation: 'WP-15: schedule GET /api/cron/sponsors with the cron secret.',
    deliveryProof: [`${BILLING}/sponsors/mail-outbox.delivery.rls.test.ts`],
  },
  'crm-forecast-snapshots': {
    state: 'dormant',
    mechanism: 'cron-route',
    schedule: '15 5 * * *',
    entries: ['/api/cron/crm/forecast-snapshots'],
    activation: 'WP-15: schedule GET /api/cron/crm/forecast-snapshots with the cron secret.',
    deliveryProof: null,
  },
} as const satisfies Record<string, ScheduledWork>);

export type ScheduledWorkId = keyof typeof scheduledWork;

/** The cause stored for work that is left over for the next run; it is not a failed item. */
export const OUT_OF_TIME = 'budget_exhausted';

/** The outcome of a run could not be stored: the run must end as failed for its scheduler. */
export const OUTCOME_NOT_STORED = 'outcome_not_stored';
