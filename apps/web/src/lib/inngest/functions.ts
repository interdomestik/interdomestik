import type { IngressCapability } from '@interdomestik/database/ingress';
import { mintIngressCapability } from '@interdomestik/database/ingress-registrar';
import { RENEWAL_NOTICE_SCHEDULE } from '@interdomestik/domain-membership-billing/renewal-notices/schedule';
import {
  PersistedClaimAiRetryableError,
  processClaimDocumentWorkflowRunService,
} from '@/lib/ai/claim-workflows';
import { processPolicyAnalysisRunService } from '@/app/api/policies/analyze/_services';
import type { ScheduledRunResult } from '@/lib/cron/run-scheduled-work';
import { OUT_OF_TIME } from '@/lib/cron/scheduled-work';
import { runMembershipRenewalNoticeSchedule } from '@/lib/membership-renewal-notice-schedule';
import { runNotificationDeliverySchedule } from '@/lib/notification-delivery-schedule';
import { NonRetriableError } from 'inngest';
import { inngest } from './client';

/**
 * AI run events carry the tenant of the tenant-scoped producer that queued the run. Workers bind
 * every run lookup to that tenant; an event without one cannot be processed and is not retried.
 */
function requireRunEvent(data: unknown): { runId: string; tenantId: string } {
  const event = (data ?? {}) as { runId?: unknown; tenantId?: unknown };
  if (typeof event.runId !== 'string' || !event.runId.trim()) {
    throw new NonRetriableError('AI run event is missing runId.');
  }
  if (typeof event.tenantId !== 'string' || !event.tenantId.trim()) {
    throw new NonRetriableError('AI run event is missing tenantId.');
  }
  return { runId: event.runId, tenantId: event.tenantId };
}

async function processClaimAiStep(
  ingress: IngressCapability<'inngest'>,
  runId: string,
  tenantId: string,
  retryFailed: boolean
) {
  try {
    return await processClaimDocumentWorkflowRunService({ runId, ingress, tenantId, retryFailed });
  } catch (error) {
    if (error instanceof PersistedClaimAiRetryableError) throw error;
    throw new NonRetriableError('Claim AI run failed before retry eligibility was persisted.', {
      cause: error,
    });
  }
}

export const notificationDeliveries = inngest.createFunction(
  { id: 'notification-deliveries' },
  { cron: '*/5 * * * *' },
  async ({ step }) => {
    const summary = await step.run('drain-notification-deliveries', async () =>
      runNotificationDeliverySchedule(mintIngressCapability('inngest'))
    );
    if (summary.outcomesNotStored > 0) {
      throw new NonRetriableError('The outcome of a notification run could not be stored.');
    }
    return summary;
  }
);

const MAX_RENEWAL_PASSES = 10;

/**
 * The one-month membership notice, once a day. A pass that runs out of time is continued by the
 * next one, which knows the failures so far: the last success of a tenant moves only when all
 * passes went well. A run with a failure ends as failed; its causes are stored per tenant, so a
 * retry by the platform would only repeat them, and the next daily run tries again.
 */
export const membershipRenewalNotices = inngest.createFunction(
  { id: RENEWAL_NOTICE_SCHEDULE.id },
  { cron: RENEWAL_NOTICE_SCHEDULE.cron },
  async ({ step }) => {
    const runPass = async (
      pass: number,
      carried: ScheduledRunResult['failures']
    ): Promise<{ passes: number }> => {
      const continues = pass < MAX_RENEWAL_PASSES;
      const run = await step.run(`deliver-renewal-notices-${pass}`, () =>
        runMembershipRenewalNoticeSchedule(mintIngressCapability('inngest'), { carried, continues })
      );
      if (run.deferred && continues) return runPass(pass + 1, realFailures(run.failures));
      if (!run.ok) {
        throw new NonRetriableError('Renewal notices failed; the causes are stored per tenant.');
      }
      return { passes: pass };
    };
    return runPass(1, []);
  }
);

/** Without the tenants that only ran out of time: the next pass continues them. */
function realFailures(failures: ScheduledRunResult['failures']) {
  return failures
    .map(({ tenantId, causes }) => ({
      tenantId,
      causes: causes.filter(cause => cause !== OUT_OF_TIME),
    }))
    .filter(({ causes }) => causes.length > 0);
}

export const policyExtractionRequested = inngest.createFunction(
  { id: 'policy-extraction-requested' },
  { event: 'policy/extract.requested' },
  async ({ event, step }) => {
    const { runId, tenantId } = requireRunEvent(event.data);
    return step.run('process-policy-extraction', async () => {
      // Invoked only through the signed Inngest serve endpoint; the service derives the tenant authority.
      const ingress = mintIngressCapability('inngest');
      return processPolicyAnalysisRunService({ runId, ingress, tenantId });
    });
  }
);

export const claimIntakeExtractionRequested = inngest.createFunction(
  { id: 'claim-intake-extraction-requested', retries: 1 },
  { event: 'claim/intake-extract.requested' },
  async ({ event, step, attempt }) => {
    const { runId, tenantId } = requireRunEvent(event.data);
    return step.run('process-claim-intake-extraction', async () => {
      const ingress = mintIngressCapability('inngest');
      return processClaimAiStep(ingress, runId, tenantId, attempt === 1);
    });
  }
);

export const legalDocumentExtractionRequested = inngest.createFunction(
  { id: 'legal-document-extraction-requested', retries: 1 },
  { event: 'legal/extract.requested' },
  async ({ event, step, attempt }) => {
    const { runId, tenantId } = requireRunEvent(event.data);
    return step.run('process-legal-document-extraction', async () => {
      const ingress = mintIngressCapability('inngest');
      return processClaimAiStep(ingress, runId, tenantId, attempt === 1);
    });
  }
);

// The signed receiver serves notification delivery and extraction. The renewal notice timer stays
// dormant until WP-15 adds it here (its activation step is in lib/cron/scheduled-work.ts).
export const inngestFunctions = [
  notificationDeliveries,
  policyExtractionRequested,
  claimIntakeExtractionRequested,
  legalDocumentExtractionRequested,
];
