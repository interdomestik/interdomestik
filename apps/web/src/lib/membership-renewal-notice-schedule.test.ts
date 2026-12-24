import type { IngressCapability } from '@interdomestik/database/ingress';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { runMembershipRenewalNoticeSchedule } from './membership-renewal-notice-schedule';

const mocks = vi.hoisted(() => ({
  tenants: vi.fn(),
  record: vi.fn(),
  run: vi.fn(),
  queue: vi.fn(),
  transports: vi.fn(),
}));
vi.mock('@interdomestik/database', () => ({
  listScheduledTenantWork: mocks.tenants,
  recordScheduledJobRun: (_tx: object, ...run: unknown[]) => mocks.record(...run),
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (_authority: unknown, action: (tx: object) => unknown) => action({}),
}));
vi.mock('@interdomestik/domain-communications/email', () => ({
  configuredEmailTransports: mocks.transports,
}));
vi.mock('@interdomestik/domain-membership-billing/renewal-notices', () => ({
  runMembershipRenewalNotices: mocks.run,
  queueMembershipRenewalNotices: mocks.queue,
}));

const ingress = Object.freeze({}) as IngressCapability<'inngest'>;
const authority = { tenantId: 'tenant_mk' };
const JOB = 'membership-renewal-notices';
const summary = {
  disabled: false,
  queued: 1,
  sent: 1,
  skipped: 0,
  held: 0,
  failed: 0,
  deferred: false,
  failures: [] as { noticeId: string; code: string }[],
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.tenants.mockResolvedValue([{ tenantId: 'tenant_mk', authority }]);
  mocks.transports.mockReturnValue(['resend']);
  mocks.run.mockResolvedValue(summary);
});
afterEach(() => vi.unstubAllEnvs());

it('hands the job the tenant page, the member date format and a time budget', async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPPORT_EMAIL', 'help@example.test');
  expect(await runMembershipRenewalNoticeSchedule(ingress)).toMatchObject({ ok: true, tenants: 1 });

  const [scope, deps, options] = mocks.run.mock.calls[0];
  expect(scope).toBe(authority);
  expect(deps).toMatchObject({ transport: 'resend', supportEmail: 'help@example.test' });
  expect(deps.renewUrl('mk')).toMatch(/^https?:\/\/[^/]+\/mk\/member\/membership$/);
  expect(deps.formatDate(new Date('2027-02-28T12:00:00Z'), 'mk')).toBe('28.02.2027');
  expect(options.budgetMs).toBeGreaterThan(200_000);
  expect(mocks.record).toHaveBeenCalledExactlyOnceWith(authority, JOB, []);
});

it('stores failed and held notices as causes, not as a success', async () => {
  mocks.run.mockResolvedValue({
    ...summary,
    held: 1,
    failed: 1,
    failures: [{ noticeId: 'notice-1', code: 'recipient_unverified' }],
  });
  expect(await runMembershipRenewalNoticeSchedule(ingress)).toMatchObject({ ok: false });
  expect(mocks.record).toHaveBeenCalledExactlyOnceWith(authority, JOB, [
    'recipient_unverified',
    'needs_reconciliation',
  ]);
});

it('claims nothing without a mail provider: the notices wait in the queue', async () => {
  mocks.transports.mockReturnValue([]);
  mocks.queue.mockResolvedValue({ disabled: false, queued: 1 });
  expect(await runMembershipRenewalNoticeSchedule(ingress)).toMatchObject({ ok: false });
  expect(mocks.run).not.toHaveBeenCalled();
  expect(mocks.record).toHaveBeenCalledExactlyOnceWith(authority, JOB, ['email_unconfigured']);
});

it('stays silent for a tenant whose switch is closed', async () => {
  mocks.run.mockResolvedValue({ ...summary, disabled: true, queued: 0, sent: 0 });
  expect(await runMembershipRenewalNoticeSchedule(ingress)).toMatchObject({ ok: true, tenants: 0 });
  expect(mocks.record).not.toHaveBeenCalled();
});
