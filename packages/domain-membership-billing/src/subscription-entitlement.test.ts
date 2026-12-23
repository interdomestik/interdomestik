import { user, type TenantTransaction } from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { caseEntry, coverageCases } from './sponsor-coverage/coverage-cases.test-support';
import { evaluateCoverage } from './sponsor-coverage/evaluate';
import { getActiveSubscription, hasActiveMembership, lockEntitlementInTx } from './subscription';

const h = vi.hoisted(() => ({
  calls: [] as string[],
  context: vi.fn(),
  resolve: vi.fn(),
  lockPerson: vi.fn(),
  lockedRows: vi.fn(),
  storedRow: vi.fn(),
}));
vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  withTenantContext: h.context,
}));
vi.mock('./sponsor-coverage/resolve', async importOriginal => ({
  ...(await importOriginal<typeof import('./sponsor-coverage/resolve')>()),
  resolveEffectiveMembership: h.resolve,
}));
vi.mock('./sponsors/handover-worker', () => ({ lockPerson: h.lockPerson }));

const lockQuery = (table: unknown) => ({
  where: vi.fn().mockReturnThis(),
  for: vi.fn((strength: string) => {
    h.calls.push(`${table === user ? 'user' : 'subscription'} ${strength}`);
    return Promise.resolve(table === user ? [{ id: 'member-1' }] : h.lockedRows());
  }),
});
const tx = {
  select: vi.fn(() => ({ from: lockQuery })),
  query: { subscriptions: { findFirst: h.storedRow } },
} as unknown as TenantTransaction;

let authority: TenantAuthority;
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  h.calls.length = 0;
  h.context.mockImplementation((_authority: unknown, action: (value: unknown) => unknown) =>
    Promise.resolve(action(tx))
  );
  h.lockPerson.mockImplementation(() => {
    h.calls.push('person');
    return Promise.resolve();
  });
  h.lockedRows.mockReturnValue([{ id: 'sub-1' }]);
});
afterEach(() => vi.useRealTimers());

function given(testCase: (typeof coverageCases)[number]) {
  vi.setSystemTime(testCase.now);
  authority = mintTestTenantAuthority('tenant-1');
  h.storedRow.mockResolvedValue(testCase.inputs.subscription ?? undefined);
  h.resolve.mockImplementation(() => {
    h.calls.push('coverage');
    return Promise.resolve(
      new Map([['member-1', evaluateCoverage(testCase.inputs, testCase.now)]])
    );
  });
}

describe('coverage case table: billing readers', () => {
  it.each(coverageCases)('hasActiveMembership: $name', async testCase => {
    given(testCase);
    await expect(hasActiveMembership('member-1', authority)).resolves.toBe(testCase.access);
  });

  // The stored row is behind the real lookup in every case, also where it must not be used.
  it.each(coverageCases)('getActiveSubscription: $name', async testCase => {
    given(testCase);
    const stored = testCase.inputs.subscription;
    const active = await getActiveSubscription('member-1', authority);
    if (testCase.source === 'sponsor' && stored) {
      expect(active).toEqual({
        ...stored,
        status: 'active',
        cancelAtPeriodEnd: true,
        gracePeriodEndsAt: null,
        planId: 'family',
        planKey: 'family-key',
        currentPeriodStart: caseEntry.termStart,
        currentPeriodEnd: caseEntry.termEnd,
      });
    } else {
      expect(active).toBe(testCase.source === 'subscription' && testCase.access ? stored : null);
    }
  });

  it.each(coverageCases)('lockEntitlementInTx: $name', async testCase => {
    given(testCase);
    const result = await lockEntitlementInTx(tx, 'tenant-1', 'member-1');
    if (testCase.access) {
      expect(result).toMatchObject({ ok: true, membership: { source: testCase.source } });
    } else {
      expect(result).toEqual({ ok: false, code: 'MEMBERSHIP_REQUIRED' });
    }
  });
});

describe('lockEntitlementInTx', () => {
  it('locks the person, the user, then the subscription row, and only then reads coverage', async () => {
    given(coverageCases[1]);
    await lockEntitlementInTx(tx, 'tenant-1', 'member-1');
    expect(h.calls).toEqual(['person', 'user share', 'subscription share', 'coverage']);
  });

  it('locks a subscription that appeared after the first lock before it grants on it', async () => {
    given(coverageCases[1]);
    h.lockedRows.mockReturnValueOnce([]);
    await expect(lockEntitlementInTx(tx, 'tenant-1', 'member-1')).resolves.toMatchObject({
      ok: true,
      membership: { source: 'subscription', subscription: { id: 'sub-1' } },
    });
    expect(h.calls).toEqual([
      'person',
      'user share',
      'subscription share',
      'coverage',
      'subscription share',
      'coverage',
    ]);
  });

  it('refuses when the subscription that appeared no longer grants once it is locked', async () => {
    const [, active, ended] = coverageCases;
    given(active);
    h.lockedRows.mockReturnValueOnce([]);
    h.resolve
      .mockResolvedValueOnce(new Map([['member-1', evaluateCoverage(active.inputs, active.now)]]))
      .mockResolvedValueOnce(new Map([['member-1', evaluateCoverage(ended.inputs, ended.now)]]));
    await expect(lockEntitlementInTx(tx, 'tenant-1', 'member-1')).resolves.toEqual({
      ok: false,
      code: 'MEMBERSHIP_REQUIRED',
    });
    expect(h.resolve).toHaveBeenCalledTimes(2);
  });

  it('throws after three rounds on a subscription it never holds, and never decides', async () => {
    given(coverageCases[1]);
    h.lockedRows.mockReturnValue([{ id: 'another-row' }]);
    await expect(lockEntitlementInTx(tx, 'tenant-1', 'member-1')).rejects.toThrow(
      'Entitlement not decided'
    );
    expect(h.resolve).toHaveBeenCalledTimes(3);
  });

  it('uses only the transaction it receives', async () => {
    given(coverageCases[1]);
    await lockEntitlementInTx(tx, 'tenant-1', 'member-1');
    expect(h.context).not.toHaveBeenCalled();
    expect(h.lockPerson).toHaveBeenCalledExactlyOnceWith(tx, 'tenant-1', 'member-1');
    expect(h.resolve.mock.calls[0][0]).toBe(tx);
  });

  it('judges the moment after the locks, not the moment of the call', async () => {
    given(coverageCases[1]);
    const after = new Date('2027-06-02T00:00:00Z');
    h.lockPerson.mockImplementation(() => {
      vi.setSystemTime(after);
      return Promise.resolve();
    });
    await lockEntitlementInTx(tx, 'tenant-1', 'member-1');
    expect(h.resolve).toHaveBeenCalledWith(tx, 'tenant-1', ['member-1'], after);
  });

  it('refuses a person the tenant does not hold', async () => {
    h.resolve.mockResolvedValue(new Map());
    await expect(lockEntitlementInTx(tx, 'tenant-1', 'stranger')).resolves.toEqual({
      ok: false,
      code: 'MEMBERSHIP_REQUIRED',
    });
  });

  it('lets a lock failure reach the caller instead of reporting no membership', async () => {
    given(coverageCases[1]);
    h.lockPerson.mockRejectedValue(new Error('lock timeout'));
    await expect(lockEntitlementInTx(tx, 'tenant-1', 'member-1')).rejects.toThrow('lock timeout');
    expect(h.resolve).not.toHaveBeenCalled();
  });
});
