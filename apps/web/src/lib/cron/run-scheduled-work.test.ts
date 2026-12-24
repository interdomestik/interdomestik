import type { IngressCapability } from '@interdomestik/database/ingress';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { recordScheduledRunForAll } from './record-scheduled-run';
import { runScheduledWork, type TenantRunOutcome } from './run-scheduled-work';

const mocks = vi.hoisted(() => ({ tenants: vi.fn(), record: vi.fn() }));
vi.mock('@interdomestik/database', () => ({
  listScheduledTenantWork: mocks.tenants,
  recordScheduledJobRun: (_tx: object, ...run: unknown[]) => mocks.record(...run),
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (_authority: unknown, action: (tx: object) => unknown) => action({}),
}));

const JOB = 'membership-renewal-notices';
const ingress = Object.freeze({}) as IngressCapability<'inngest'>;
const work = ['a', 'b', 'c'].map(tenantId => ({ tenantId, authority: { tenantId } }));
const recorded = () =>
  mocks.record.mock.calls.map(([scope, job, causes]) => [scope.tenantId, job, causes]);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.tenants.mockResolvedValue(work);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

it('stores one outcome per tenant and goes on after a failed or throwing tenant', async () => {
  const outcomes: Record<string, () => Promise<TenantRunOutcome>> = {
    a: () => Promise.reject(new TypeError('private address of a member')),
    b: () => Promise.resolve({ causes: ['recipient_missing'] }),
    c: () => Promise.resolve({ causes: [] }),
  };
  const result = await runScheduledWork(JOB, ingress, ({ tenantId }) => outcomes[tenantId]());

  expect(recorded()).toEqual([
    ['a', JOB, ['TypeError']],
    ['b', JOB, ['recipient_missing']],
    ['c', JOB, []],
  ]);
  expect(result).toEqual({
    ok: false,
    deferred: false,
    tenants: 3,
    failures: [
      { tenantId: 'a', causes: ['TypeError'] },
      { tenantId: 'b', causes: ['recipient_missing'] },
    ],
  });
});

it('records nothing for a tenant that has the job switched off', async () => {
  const result = await runScheduledWork(JOB, ingress, () =>
    Promise.resolve({ causes: [], disabled: true })
  );
  expect(mocks.record).not.toHaveBeenCalled();
  expect(result).toMatchObject({ ok: true, tenants: 0 });
});

it('is not a success when the outcome cannot be stored', async () => {
  mocks.tenants.mockResolvedValue(work.slice(0, 1));
  mocks.record.mockRejectedValue(new Error('database unavailable'));
  const result = await runScheduledWork(JOB, ingress, () => Promise.resolve({ causes: [] }));
  expect(result).toMatchObject({
    ok: false,
    failures: [{ tenantId: 'a', causes: ['outcome_not_stored'] }],
  });
});

it('leaves the remaining tenants to a following run when the time is used up', async () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  const run = vi.fn(() => {
    clock.mockReturnValue(950);
    return Promise.resolve({ causes: [] });
  });
  const result = await runScheduledWork(JOB, ingress, run, {
    budgetMs: 1000,
    tenantMinimumMs: 100,
  });
  expect(run).toHaveBeenCalledExactlyOnceWith(work[0], 1000);
  expect(recorded()).toEqual([
    ['a', JOB, []],
    ['b', JOB, ['budget_exhausted']],
    ['c', JOB, ['budget_exhausted']],
  ]);
  expect(result).toMatchObject({ ok: false, deferred: true });
});

it('stores a job-wide outcome for every tenant and reports one that is missing', async () => {
  mocks.record.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('unavailable'));
  await expect(recordScheduledRunForAll(ingress, 'crm-forecast-snapshots', [])).resolves.toBe(
    false
  );
  expect(recorded().map(([tenantId]) => tenantId)).toEqual(['a', 'b', 'c']);
  mocks.tenants.mockRejectedValue(new Error('unavailable'));
  await expect(recordScheduledRunForAll(ingress, 'crm-forecast-snapshots', [])).resolves.toBe(
    false
  );
});
