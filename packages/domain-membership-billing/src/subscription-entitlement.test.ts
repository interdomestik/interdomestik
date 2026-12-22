import type { TenantTransaction } from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { coverageCases } from './sponsor-coverage/coverage-cases.test-support';
import { evaluateCoverage } from './sponsor-coverage/evaluate';
import { getActiveSubscription, hasActiveMembership, lockEntitlementInTx } from './subscription';

const h = vi.hoisted(() => ({
  calls: [] as string[],
  context: vi.fn(),
  resolve: vi.fn(),
  lockPerson: vi.fn(),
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

const lockQuery = {
  from: vi.fn().mockReturnThis(),
  where: vi.fn().mockReturnThis(),
  for: vi.fn(async (strength: string) => {
    h.calls.push(`subscription ${strength}`);
    return [];
  }),
};
const tx = {
  select: vi.fn(() => lockQuery),
  query: { subscriptions: { findFirst: vi.fn(async () => null) } },
} as unknown as TenantTransaction;

let authority: TenantAuthority;
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  h.calls.length = 0;
  h.context.mockImplementation(async (_authority: unknown, action: (value: unknown) => unknown) =>
    action(tx)
  );
  h.lockPerson.mockImplementation(async () => void h.calls.push('person'));
});
afterEach(() => vi.useRealTimers());

function given(testCase: (typeof coverageCases)[number]) {
  vi.setSystemTime(testCase.now);
  authority = mintTestTenantAuthority('tenant-1');
  h.resolve.mockImplementation(async () => {
    h.calls.push('coverage');
    return new Map([['member-1', evaluateCoverage(testCase.inputs, testCase.now)]]);
  });
}

describe('coverage case table: billing readers', () => {
  it.each(coverageCases)('hasActiveMembership: $name', async testCase => {
    given(testCase);
    await expect(hasActiveMembership('member-1', authority)).resolves.toBe(testCase.access);
  });

  it.each(coverageCases.filter(({ source }) => source !== 'sponsor'))(
    'getActiveSubscription returns only a subscription that grants access: $name',
    async testCase => {
      given(testCase);
      const expected =
        testCase.source === 'subscription' && testCase.access ? testCase.inputs.subscription : null;
      await expect(getActiveSubscription('member-1', authority)).resolves.toBe(expected);
    }
  );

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
  it('locks the person, then the subscription row, and only then reads coverage', async () => {
    given(coverageCases[1]);
    await lockEntitlementInTx(tx, 'tenant-1', 'member-1');
    expect(h.calls).toEqual(['person', 'subscription share', 'coverage']);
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
    h.lockPerson.mockImplementation(async () => void vi.setSystemTime(after));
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
