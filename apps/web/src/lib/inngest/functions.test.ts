import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  class PersistedClaimAiRetryableError extends Error {}

  return {
    PersistedClaimAiRetryableError,
    mintIngressCapability: vi.fn(() => Object.freeze({ minted: true })),
    createFunction: vi.fn(
      (
        config: { id: string },
        trigger: { cron?: string },
        handler: (...args: unknown[]) => unknown
      ) => ({
        config,
        handler,
        trigger,
      })
    ),
    processClaimDocumentWorkflowRunService: vi.fn(),
    processPolicyAnalysisRunService: vi.fn(),
    runMembershipRenewalNoticeSchedule: vi.fn(),
    runNotificationDeliverySchedule: vi.fn(),
  };
});

vi.mock('@interdomestik/database/ingress-registrar', () => ({
  mintIngressCapability: mocks.mintIngressCapability,
}));
vi.mock('./client', () => ({ inngest: { createFunction: mocks.createFunction } }));
vi.mock('@/lib/membership-renewal-notice-schedule', () => ({
  runMembershipRenewalNoticeSchedule: mocks.runMembershipRenewalNoticeSchedule,
}));
vi.mock('@/lib/ai/claim-workflows', () => ({
  PersistedClaimAiRetryableError: mocks.PersistedClaimAiRetryableError,
  processClaimDocumentWorkflowRunService: mocks.processClaimDocumentWorkflowRunService,
}));
vi.mock('@/app/api/policies/analyze/_services', () => ({
  processPolicyAnalysisRunService: mocks.processPolicyAnalysisRunService,
}));
vi.mock('@/lib/notification-delivery-schedule', () => ({
  runNotificationDeliverySchedule: mocks.runNotificationDeliverySchedule,
}));

import { NonRetriableError } from 'inngest';
import { scheduledJobs } from '../cron/scheduled-jobs';
import { scheduledWork } from '../cron/scheduled-work';

import {
  claimIntakeExtractionRequested,
  inngestFunctions,
  legalDocumentExtractionRequested,
  membershipRenewalNotices,
  notificationDeliveries,
  policyExtractionRequested,
} from './functions';

const timerInventory = mocks.createFunction.mock.calls.flatMap(([{ id }, { cron }], index) => {
  if (cron === undefined) return [];
  const timer = mocks.createFunction.mock.results[index].value;
  return inngestFunctions.some(served => Object.is(served, timer))
    ? [{ id, state: 'scheduled', schedule: cron }]
    : [{ id, state: 'dormant' }];
});

type AiRunHandler = (args: {
  event: { data: Record<string, unknown> | undefined };
  step: { run: (name: string, callback: () => unknown) => unknown };
  attempt: number;
}) => Promise<unknown>;

const step = { run: vi.fn(async (_name: string, callback: () => unknown) => callback()) };

const handlers = [
  {
    name: 'policyExtractionRequested',
    handler: (policyExtractionRequested as unknown as { handler: AiRunHandler }).handler,
    service: mocks.processPolicyAnalysisRunService,
  },
  {
    name: 'claimIntakeExtractionRequested',
    handler: (claimIntakeExtractionRequested as unknown as { handler: AiRunHandler }).handler,
    service: mocks.processClaimDocumentWorkflowRunService,
  },
  {
    name: 'legalDocumentExtractionRequested',
    handler: (legalDocumentExtractionRequested as unknown as { handler: AiRunHandler }).handler,
    service: mocks.processClaimDocumentWorkflowRunService,
  },
];

describe('AI run Inngest handlers tenant binding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.processClaimDocumentWorkflowRunService.mockResolvedValue({ status: 'completed' });
    mocks.processPolicyAnalysisRunService.mockResolvedValue({ status: 'completed' });
  });

  describe.each(handlers)('$name', ({ handler, service }) => {
    it.each([
      ['no event data', undefined],
      ['no tenantId', { runId: 'run-1' }],
      ['an empty tenantId', { runId: 'run-1', tenantId: '' }],
      ['a blank tenantId', { runId: 'run-1', tenantId: '   ' }],
      ['a non-string tenantId', { runId: 'run-1', tenantId: 42 }],
      ['no runId', { tenantId: 'tenant_mk' }],
      ['a blank runId', { runId: ' ', tenantId: 'tenant_mk' }],
    ])('rejects an event with %s as non-retriable without processing', async (_case, data) => {
      const thrown = await handler({ event: { data }, step, attempt: 0 }).catch(
        (error: unknown) => error
      );

      expect(thrown).toBeInstanceOf(NonRetriableError);
      expect(service).not.toHaveBeenCalled();
      expect(step.run).not.toHaveBeenCalled();
    });

    it('does not retry a tenantless event on any attempt', async () => {
      for (const attempt of [0, 1, 2]) {
        await expect(
          handler({ event: { data: { runId: 'run-1' } }, step, attempt })
        ).rejects.toBeInstanceOf(NonRetriableError);
      }
      expect(service).not.toHaveBeenCalled();
    });

    it('passes the event runId and tenantId through to the processing service', async () => {
      await handler({
        event: { data: { runId: 'run-1', tenantId: 'tenant_mk' } },
        step,
        attempt: 0,
      });

      expect(service).toHaveBeenCalledTimes(1);
      expect(service).toHaveBeenCalledWith(
        expect.objectContaining({ runId: 'run-1', tenantId: 'tenant_mk' })
      );
    });
  });

  it('forwards the retry intent alongside the tenant for claim workflows', async () => {
    for (const { handler } of handlers.slice(1)) {
      mocks.processClaimDocumentWorkflowRunService.mockClear();
      await handler({
        event: { data: { runId: 'run-1', tenantId: 'tenant_mk' } },
        step,
        attempt: 1,
      });
      expect(mocks.processClaimDocumentWorkflowRunService).toHaveBeenCalledWith({
        runId: 'run-1',
        ingress: expect.any(Object),
        tenantId: 'tenant_mk',
        retryFailed: true,
      });
    }
  });

  it('passes exactly { runId, ingress, tenantId } to the policy service', async () => {
    await handlers[0].handler({
      event: { data: { runId: 'run-1', tenantId: 'tenant_mk', policyId: 'policy-1' } },
      step,
      attempt: 0,
    });

    expect(mocks.processPolicyAnalysisRunService).toHaveBeenCalledWith({
      runId: 'run-1',
      ingress: expect.any(Object),
      tenantId: 'tenant_mk',
    });
  });

  it.each(handlers)(
    '$name hands its service the capability it minted, never one carried by the event',
    async ({ handler, service }) => {
      const forged = Object.freeze({ forged: true });

      await handler({
        event: {
          data: {
            runId: 'run-1',
            tenantId: 'tenant_mk',
            ingress: forged,
            authority: forged,
          },
        },
        step,
        attempt: 0,
      });

      expect(mocks.mintIngressCapability).toHaveBeenCalledTimes(1);
      expect(mocks.mintIngressCapability).toHaveBeenCalledWith('inngest');
      const call = service.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(call.ingress).toBe(mocks.mintIngressCapability.mock.results[0].value);
      expect(call.ingress).not.toBe(forged);
      expect(call).not.toHaveProperty('authority');
    }
  );

  it.each(handlers)(
    '$name mints a fresh capability for every step invocation',
    async ({ handler, service }) => {
      const event = { data: { runId: 'run-1', tenantId: 'tenant_mk' } };

      await handler({ event, step, attempt: 0 });
      await handler({ event, step, attempt: 1 });

      expect(service.mock.calls[0]?.[0].ingress).not.toBe(service.mock.calls[1]?.[0].ingress);
    }
  );
});

type ScheduledHandler = (args: {
  step: { run: (name: string, callback: () => unknown) => unknown };
}) => Promise<unknown>;

describe('scheduled Inngest handlers', () => {
  const renew = (membershipRenewalNotices as unknown as { handler: ScheduledHandler }).handler;
  const schedule = mocks.runMembershipRenewalNoticeSchedule;
  const done = { ok: true, deferred: false, tenants: 1, failures: [] };
  const outOfTime = {
    ok: false,
    deferred: true,
    tenants: 1,
    failures: [{ tenantId: 'tenant_mk', causes: ['budget_exhausted'] }],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    schedule.mockReset();
    mocks.mintIngressCapability.mockImplementation(() => Object.freeze({ minted: true }));
  });

  it('continues a renewal pass that ran out of time, each with a fresh capability', async () => {
    schedule.mockResolvedValueOnce(outOfTime).mockResolvedValueOnce(done);

    await expect(renew({ step })).resolves.toEqual({ passes: 2 });

    expect(step.run.mock.calls.map(([name]) => name)).toEqual([
      'deliver-renewal-notices-1',
      'deliver-renewal-notices-2',
    ]);
    expect(mocks.mintIngressCapability.mock.calls).toEqual([['inngest'], ['inngest']]);
    expect(schedule.mock.calls[0][0]).not.toBe(schedule.mock.calls[1][0]);
  });

  it('ends as failed after a failed item, also when a later pass succeeds', async () => {
    const failures = [{ tenantId: 'tenant_mk', causes: ['recipient_missing', 'budget_exhausted'] }];
    schedule.mockResolvedValueOnce({ ...outOfTime, failures }).mockResolvedValueOnce(done);

    await expect(renew({ step })).rejects.toBeInstanceOf(NonRetriableError);
    expect(schedule).toHaveBeenCalledTimes(2);
  });

  it('stops after ten passes and does not call the unfinished work a success', async () => {
    schedule.mockResolvedValue(outOfTime);

    await expect(renew({ step })).rejects.toBeInstanceOf(NonRetriableError);
    expect(schedule).toHaveBeenCalledTimes(10);
  });

  it('serves the notification timer and extraction while the renewal timer stays dormant', async () => {
    expect(inngestFunctions).toEqual([
      notificationDeliveries,
      policyExtractionRequested,
      claimIntakeExtractionRequested,
      legalDocumentExtractionRequested,
    ]);
    expect(inngestFunctions).not.toContain(membershipRenewalNotices);
    expect(timerInventory).toEqual([
      { id: 'notification-deliveries', state: 'scheduled', schedule: '*/5 * * * *' },
      { id: 'membership-renewal-notices', state: 'dormant' },
    ]);
    expect(scheduledJobs.inngestTimers).toEqual(timerInventory);
    await handlers[0].handler({
      event: { data: { runId: 'run-1', tenantId: 'tenant_mk' } },
      step,
      attempt: 0,
    });
    expect(schedule).not.toHaveBeenCalled();
  });

  it('declares every timer with the same schedule in the registry of scheduled work', () => {
    for (const timer of [notificationDeliveries, membershipRenewalNotices]) {
      const { config, trigger } = timer as unknown as {
        config: { id: keyof typeof scheduledWork };
        trigger: { cron: string };
      };
      expect(scheduledWork[config.id]).toMatchObject({
        mechanism: 'inngest',
        schedule: trigger.cron,
        entries: expect.arrayContaining([config.id]),
      });
    }
  });
});
