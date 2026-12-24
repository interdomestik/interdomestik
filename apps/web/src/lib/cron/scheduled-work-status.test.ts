import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, expect, it, vi } from 'vitest';

import { scheduledWork } from './scheduled-work';
import { readScheduledWorkStatus } from './scheduled-work-status';

const mocks = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@interdomestik/database', () => ({ readScheduledJobRuns: mocks.read }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (_authority: unknown, action: (tx: object) => unknown) => action({}),
}));

const session = (role: string) =>
  mintTestTenantAuthority('tenant_mk', { purpose: 'session', userId: 'user-1', role });

beforeEach(() => {
  mocks.read.mockReset();
});

it('lists every registered job with its schedule and last success', async () => {
  const at = '2027-01-01T08:00:00.000Z';
  mocks.read.mockResolvedValue([
    {
      jobId: 'membership-renewal-notices',
      lastRunAt: at,
      lastSuccessAt: at,
      lastFailureAt: null,
      lastFailureCauses: [],
    },
  ]);
  const status = await readScheduledWorkStatus(session('tenant_admin'));
  expect(status.map(({ jobId }) => jobId)).toEqual(Object.keys(scheduledWork));
  expect(status.find(({ jobId }) => jobId === 'membership-renewal-notices')).toMatchObject({
    state: 'dormant',
    schedule: 'TZ=Europe/Skopje 0 9 * * *',
    lastSuccessAt: at,
  });
  expect(status.find(({ jobId }) => jobId === 'crm-forecast-snapshots')).toMatchObject({
    lastRunAt: null,
    lastSuccessAt: null,
  });
});

it.each(['member', 'agent', 'staff'])('refuses a %s before reading', async role => {
  await expect(readScheduledWorkStatus(session(role))).rejects.toThrow('Only an administrator');
  expect(mocks.read).not.toHaveBeenCalled();
});

it('passes a failed read on instead of showing that no run happened', async () => {
  mocks.read.mockRejectedValue(new Error('unavailable'));
  await expect(readScheduledWorkStatus(session('tenant_admin'))).rejects.toThrow('unavailable');
});
