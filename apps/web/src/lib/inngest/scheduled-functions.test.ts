import { NonRetriableError } from 'inngest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  mintIngressCapability: vi.fn(),
  runMembershipRenewalNoticeSchedule: vi.fn(),
  runNotificationDeliverySchedule: vi.fn(),
}));

vi.mock('@interdomestik/database/ingress-registrar', () => ({
  mintIngressCapability: mocks.mintIngressCapability,
}));
vi.mock('./client', () => ({
  inngest: {
    createFunction: (config: unknown, trigger: unknown, handler: unknown) => ({
      config,
      trigger,
      handler,
    }),
  },
}));
vi.mock('@/lib/ai/claim-workflows', () => ({
  PersistedClaimAiRetryableError: class extends Error {},
  processClaimDocumentWorkflowRunService: vi.fn(),
}));
vi.mock('@/app/api/policies/analyze/_services', () => ({
  processPolicyAnalysisRunService: vi.fn(),
}));
vi.mock('@/lib/notification-delivery-schedule', () => ({
  runNotificationDeliverySchedule: mocks.runNotificationDeliverySchedule,
}));
vi.mock('@/lib/membership-renewal-notice-schedule', () => ({
  runMembershipRenewalNoticeSchedule: mocks.runMembershipRenewalNoticeSchedule,
}));

import { membershipRenewalNotices, notificationDeliveries } from './functions';

type ScheduledHandler = (args: {
  step: { run: (name: string, callback: () => unknown) => unknown };
}) => Promise<unknown>;

const step = { run: vi.fn() };

describe('runs of the scheduled Inngest handlers', () => {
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
    vi.resetAllMocks();
    mocks.mintIngressCapability.mockImplementation(() => Object.freeze({ minted: true }));
    step.run.mockImplementation((_name: string, callback: () => unknown) =>
      Promise.resolve(callback())
    );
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
    schedule.mockResolvedValueOnce({ ...outOfTime, failures });

    const carried = [{ tenantId: 'tenant_mk', causes: ['recipient_missing'] }];
    schedule.mockResolvedValueOnce({ ...done, ok: false, failures: carried });

    await expect(renew({ step })).rejects.toBeInstanceOf(NonRetriableError);
    expect(schedule.mock.calls.map(([, pass]) => pass)).toEqual([
      { carried: [], continues: true },
      { carried, continues: true },
    ]);
  });

  it('stops after ten passes and does not call the unfinished work a success', async () => {
    schedule.mockResolvedValue(outOfTime);

    await expect(renew({ step })).rejects.toBeInstanceOf(NonRetriableError);
    expect(schedule).toHaveBeenCalledTimes(10);
    expect(schedule.mock.calls.at(-1)?.[1]).toEqual({ carried: [], continues: false });
  });

  it('fails a notification run whose outcome could not be stored', async () => {
    const drain = (notificationDeliveries as unknown as { handler: ScheduledHandler }).handler;
    const summary = { tenantFailures: 1, outcomesNotStored: 0 };
    mocks.runNotificationDeliverySchedule.mockResolvedValueOnce(summary);
    await expect(drain({ step })).resolves.toEqual(summary);
    mocks.runNotificationDeliverySchedule.mockResolvedValueOnce({
      ...summary,
      outcomesNotStored: 1,
    });
    await expect(drain({ step })).rejects.toBeInstanceOf(NonRetriableError);
  });
});
