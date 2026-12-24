import type { IngressCapability } from '@interdomestik/database/ingress';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { failureCause, recordScheduledRunForAll } from './record-scheduled-run';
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
    ['a', JOB, ['unexpected_error']],
    ['b', JOB, ['recipient_missing']],
    ['c', JOB, []],
  ]);
  expect(result).toEqual({
    ok: false,
    deferred: false,
    tenants: 3,
    failures: [
      { tenantId: 'a', causes: ['unexpected_error'] },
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
    ['b', JOB, ['budget_exhausted']],
    ['c', JOB, ['budget_exhausted']],
    ['a', JOB, []],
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

it('stores no success before the last pass and none for a tenant that failed in an earlier one', async () => {
  const first: Record<string, TenantRunOutcome> = {
    a: { causes: ['recipient_missing'], deferred: true },
    b: { causes: [] },
    c: { causes: [], deferred: true },
  };
  const pass = await runScheduledWork(JOB, ingress, w => Promise.resolve(first[w.tenantId]), {
    continues: true,
  });
  expect(recorded()).toEqual([['a', JOB, ['recipient_missing', 'budget_exhausted']]]);
  expect(pass).toMatchObject({ ok: false, deferred: true });

  mocks.record.mockClear();
  const last = await runScheduledWork(JOB, ingress, () => Promise.resolve({ causes: [] }), {
    carried: [{ tenantId: 'a', causes: ['recipient_missing'] }],
    continues: true,
  });
  expect(recorded()).toEqual([
    ['a', JOB, ['recipient_missing']],
    ['b', JOB, []],
    ['c', JOB, []],
  ]);
  expect(last).toMatchObject({ ok: false, deferred: false });
});

it('keeps an earlier failure of a tenant that is switched off meanwhile', async () => {
  const carried = [{ tenantId: 'a', causes: ['recipient_missing'] }];
  const off = () => Promise.resolve({ causes: [], disabled: true });
  const result = await runScheduledWork(JOB, ingress, off, { carried });
  expect(result).toMatchObject({ ok: false, failures: carried });
});

it.each([
  [Object.assign(new Error('private'), { code: '23505' }), 'database_error'],
  [new Error('query failed', { cause: { code: '57014' } }), 'database_error'],
  [{ name: 'Alice', code: '2025550100' }, 'unexpected_error'],
  [new TypeError('private'), 'unexpected_error'],
])('names a thrown error by a fixed code only (%#)', (error, cause) => {
  expect(failureCause(error)).toBe(cause);
});
