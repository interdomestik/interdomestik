import { afterEach, describe, expect, it, vi } from 'vitest';
import { mintIngressCapability } from '@interdomestik/database/ingress-registrar';
import { runNotificationDeliverySchedule } from './notification-delivery-schedule';

const mocks = vi.hoisted(() => ({ tenants: vi.fn(), run: vi.fn(), record: vi.fn() }));
vi.mock('@interdomestik/database', () => ({
  listScheduledTenantWork: mocks.tenants,
  recordScheduledJobRun: (_tx: object, ...run: unknown[]) => mocks.record(...run),
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (_authority: unknown, action: (tx: object) => unknown) => action({}),
}));
vi.mock('@interdomestik/domain-claims/staff-claims/scope', () => ({
  buildStaffClaimReadScope: vi.fn(),
}));
vi.mock('@interdomestik/domain-claims/claims/notification-delivery-runner', () => ({
  runNotificationDeliveries: mocks.run,
}));
const summary = {
  sent: 1,
  skipped: 0,
  queued: 0,
  failed: 0,
  unconfirmed: 0,
  lease_lost: 0,
  lease_short: 0,
  budget_short: 0,
  drained: true,
  failures: [] as { id: string; code: string }[],
};
const work = [
  { tenantId: 'a', authority: {} },
  { tenantId: 'b', authority: {} },
];

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe('notification delivery schedule', () => {
  it('rotates the tenant that gets first access to the shared budget', async () => {
    const ingress = mintIngressCapability('inngest');
    mocks.tenants.mockResolvedValue(work);
    mocks.run.mockResolvedValue(summary);
    const now = vi.spyOn(Date, 'now').mockReturnValue(0);
    await runNotificationDeliverySchedule(ingress);
    now.mockReturnValue(300_000);
    await runNotificationDeliverySchedule(ingress);
    expect(mocks.tenants).toHaveBeenCalledWith(ingress);
    expect(mocks.run.mock.calls.map(call => call[0])).toEqual([
      work[0].authority,
      work[1].authority,
      work[1].authority,
      work[0].authority,
    ]);
  });

  it('records a failed tenant and processes later tenants', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(0);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.tenants.mockResolvedValue(work);
    mocks.run.mockRejectedValueOnce(new Error('sensitive cause')).mockResolvedValueOnce(summary);
    const result = await runNotificationDeliverySchedule(mintIngressCapability('inngest'));
    expect(result).toMatchObject({ tenantFailures: 1, tenants: 1, sent: 1 });
    expect(error).toHaveBeenCalledWith(expect.any(String), {
      tenantId: 'a',
      error: expect.any(Error),
    });
    expect(mocks.record.mock.calls).toEqual([
      [work[0].authority, 'notification-deliveries', ['unexpected_error']],
      [work[1].authority, 'notification-deliveries', []],
    ]);
  });

  it(
    'handles consecutive synchronous tenant failures without growing the stack',
    { timeout: 20_000 },
    async () => {
      const tenants = Array.from({ length: 12_000 }, (_, id) => ({
        tenantId: `tenant-${id}`,
        authority: {},
      }));
      const failure = new Error('tenant failed');
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(performance, 'now').mockReturnValue(0);
      mocks.tenants.mockResolvedValue(tenants);
      mocks.run.mockImplementation(() => {
        throw failure;
      });

      const result = await runNotificationDeliverySchedule(mintIngressCapability('inngest'));
      expect(result.tenantFailures).toBe(tenants.length);
    }
  );

  it('does not start another tenant after the shared budget is spent even if the wall clock moves backward', async () => {
    const wallClock = vi.spyOn(Date, 'now').mockReturnValue(300_000);
    const elapsed = vi.spyOn(performance, 'now').mockReturnValue(0);
    mocks.tenants.mockResolvedValue(work);
    mocks.run.mockImplementation(() => {
      wallClock.mockReturnValue(0);
      elapsed.mockReturnValue(150_001);
      return Promise.resolve(summary);
    });

    const result = await runNotificationDeliverySchedule(mintIngressCapability('inngest'));

    expect(mocks.run).toHaveBeenCalledExactlyOnceWith(work[1].authority, expect.anything(), {
      budgetMs: 240_000,
      providerTimeoutMs: 60_000,
    });
    expect(result).toMatchObject({ tenants: 1, tenantsDeferred: 1 });
    expect(mocks.record).toHaveBeenCalledWith(work[0].authority, 'notification-deliveries', [
      'budget_exhausted',
    ]);
  });

  it('stores the cause of every failed item and never reports an unstored outcome as success', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(0);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.tenants.mockResolvedValue(work);
    mocks.run
      .mockResolvedValueOnce({
        ...summary,
        queued: 1,
        unconfirmed: 1,
        failures: [
          { id: 'delivery-1', code: 'provider_failed' },
          { id: 'delivery-2', code: 'finish_missing' },
        ],
      })
      .mockResolvedValueOnce(summary);
    mocks.record
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('database unavailable'));

    const result = await runNotificationDeliverySchedule(mintIngressCapability('inngest'));

    expect(mocks.record).toHaveBeenNthCalledWith(1, work[0].authority, 'notification-deliveries', [
      'provider_failed',
      'finish_missing',
    ]);
    expect(result).toMatchObject({
      tenants: 2,
      tenantFailures: 1,
      outcomesNotStored: 1,
      failed: 0,
      unconfirmed: 1,
    });
  });

  it('stores a cause when the time ended between two deliveries', async () => {
    mocks.tenants.mockResolvedValue(work.slice(0, 1));
    mocks.run.mockResolvedValue({ ...summary, sent: 3, drained: false });
    const result = await runNotificationDeliverySchedule(mintIngressCapability('inngest'));
    expect(mocks.record).toHaveBeenCalledWith(work[0].authority, 'notification-deliveries', [
      'budget_exhausted',
    ]);
    expect(result).toMatchObject({ sent: 3, budgetShort: 0, leaseShort: 0 });
  });

  it('names a failed tenant whose cause could not be stored either', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.tenants.mockResolvedValue(work.slice(0, 1));
    mocks.run.mockRejectedValue(new Error('delivery failed'));
    mocks.record.mockRejectedValue(new Error('database unavailable'));
    const result = await runNotificationDeliverySchedule(mintIngressCapability('inngest'));
    expect(result).toMatchObject({ tenantFailures: 1, outcomesNotStored: 1 });
  });
});
