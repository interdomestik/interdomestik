import { expect, it } from 'vitest';

import {
  paymentPortTestScheduledAuthority,
  paymentPortTestSession,
} from '../../../database/test/exchange-rates.fixture';
import {
  DAY,
  jobDeps,
  notices,
  openSwitch,
  seedMember,
  stageRow,
  stubProvider,
  tenantA,
  restoreStubsAfterEach,
  rlsRun,
} from './__tests__/renewal-notices.test-support';

restoreStubsAfterEach();

it(
  'retries a failed notice later with its code, fails it at the eighth attempt and lists it for staff',
  rlsRun(async ({ admin }) => {
    await seedMember(admin, tenantA, 'unreachable', new Date(Date.now() + 10 * DAY));
    // Nobody confirmed the mailbox, so the notice may not be sent.
    await admin`update "user" set "emailVerified" = false where id = 'unreachable'`;
    await openSwitch(admin, tenantA);
    const { listRenewalNoticesNeedingAttention, runMembershipRenewalNotices } =
      await import('./index');
    const provider = stubProvider();
    const authority = paymentPortTestScheduledAuthority(tenantA);
    const staff = paymentPortTestSession(tenantA, 'staff-1', 'staff');
    const run = () => runMembershipRenewalNotices(authority, jobDeps());
    const failure = expect.objectContaining({ code: 'recipient_unverified' });

    for (const attempts of [1, 2, 3, 4, 5, 6, 7]) {
      expect(await run()).toMatchObject({ sent: 0, failed: 1, failures: [failure] });
      const [row] = await notices(admin);
      expect(row).toMatchObject({
        state: 'queued',
        attempts,
        last_error_code: 'recipient_unverified',
      });
      expect(new Date(row.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
      // Before its time the notice is not tried again.
      expect(await run()).toMatchObject({ failed: 0, failures: [] });
      expect((await notices(admin))[0].attempts).toBe(attempts);
      expect(await listRenewalNoticesNeedingAttention(staff)).toEqual([]);
      await stageRow(
        admin,
        () => admin`update membership_renewal_notices set next_attempt_at = now()`
      );
    }

    expect(await run()).toMatchObject({ sent: 0, failed: 1, failures: [failure] });
    expect((await notices(admin))[0]).toMatchObject({ state: 'failed', attempts: 8 });
    expect(await listRenewalNoticesNeedingAttention(staff)).toEqual([
      expect.objectContaining({
        kind: 'failed',
        memberUserId: 'unreachable',
        attempts: 8,
        lastErrorCode: 'recipient_unverified',
      }),
    ]);
    // A failed notice still holds its period: no later run queues or sends another one.
    expect(await run()).toMatchObject({ queued: 0, sent: 0, failed: 0 });
    expect(await notices(admin)).toHaveLength(1);
    expect(provider).not.toHaveBeenCalled();
  }),
  180_000
);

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
