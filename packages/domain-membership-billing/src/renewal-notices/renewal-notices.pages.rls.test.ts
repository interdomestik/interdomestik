import { expect, it } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import {
  DAY,
  jobDeps,
  openSwitch,
  seedMember,
  stubProvider,
  tenantA,
  restoreStubsAfterEach,
  rlsRun,
} from './__tests__/renewal-notices.test-support';

restoreStubsAfterEach();

it(
  'tries every due notice once within its time, page after page, and says when time ran out',
  rlsRun(async ({ admin }) => {
    const members = ['page-1', 'page-2', 'page-3', 'page-4', 'page-5'];
    for (const member of members) {
      await seedMember(admin, tenantA, member, new Date(Date.now() + 10 * DAY));
    }
    await openSwitch(admin, tenantA);
    const { runMembershipRenewalNotices } = await import('./index');
    const provider = stubProvider();
    const authority = paymentPortTestScheduledAuthority(tenantA);

    // A page size that selects nothing could never end; a longer run would meet its own retries.
    for (const options of [
      { limit: 0, budgetMs: 1000 },
      { limit: 2, budgetMs: 15 * 60_000 },
    ]) {
      await expect(runMembershipRenewalNotices(authority, jobDeps(), options)).rejects.toThrow(
        RangeError
      );
    }
    expect(
      await runMembershipRenewalNotices(authority, jobDeps(), { limit: 2, budgetMs: 1 })
    ).toMatchObject({ queued: 5, sent: 0, deferred: true });
    expect(provider).not.toHaveBeenCalled();

    expect(
      await runMembershipRenewalNotices(authority, jobDeps(), { limit: 2, budgetMs: 60_000 })
    ).toMatchObject({ queued: 0, sent: 5, failed: 0, deferred: false });
    expect(new Set(provider.sentTo()).size).toBe(5);
    expect(provider).toHaveBeenCalledTimes(5);
  }),
  120_000
);
