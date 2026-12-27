import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deps, hoisted, seed } from './dunning-order.fixture';
import { pastDue, T1, T2 } from './dunning-order.test-support';

// The real cover read, so that every transaction of the path is counted.
vi.doUnmock('./dunning-sponsor');
vi.doMock('../../sponsor-coverage/outlook', () => ({
  readSponsorOutlook: () => Promise.resolve(new Map()),
}));
const { handleSubscriptionPastDue } = await import('./dunning');

// Member profile, sponsor cover, ordered write, delivery: the language adds none.
const TRANSACTIONS = 4;

describe('language of the past-due mail', () => {
  beforeEach(() => seed('active', T1, 'evt_old'));

  it("writes both stored copies in the tenant's language without a further transaction", async () => {
    await handleSubscriptionPastDue(pastDue(T2, 'evt_due'), deps);
    expect(hoisted.withTenantContext).toHaveBeenCalledTimes(TRANSACTIONS);
    const copies = vi.mocked(deps.preparePastDueEmail).mock.calls.map(([, params]) => params);
    expect(copies).toHaveLength(2);
    for (const params of copies) expect(params).toMatchObject({ locale: 'sq' });
  });

  it('replays a stored mail without a further transaction', async () => {
    hoisted.store.crashAfterCommit = true;
    await expect(handleSubscriptionPastDue(pastDue(T2, 'evt_due'), deps)).rejects.toThrow();
    hoisted.withTenantContext.mockClear();
    await handleSubscriptionPastDue(pastDue(T2, 'evt_due'), deps);
    expect(hoisted.withTenantContext).toHaveBeenCalledTimes(TRANSACTIONS);
    expect(deps.sendPreparedPastDueEmail).toHaveBeenCalledTimes(1);
  });
});
