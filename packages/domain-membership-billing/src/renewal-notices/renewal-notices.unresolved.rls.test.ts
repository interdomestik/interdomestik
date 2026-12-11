import { expect, it, vi } from 'vitest';

import {
  paymentPortTestScheduledAuthority,
  paymentPortTestSession,
} from '../../../database/test/exchange-rates.fixture';
import {
  DAY,
  expectDenied,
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
import { transportHook } from './__tests__/transport-hook';

vi.mock('@interdomestik/domain-communications/email', async () => {
  const { mockEmailTransport } = await import('./__tests__/transport-hook');
  return mockEmailTransport();
});

restoreStubsAfterEach(() => {
  transportHook.beforeSend = null;
});

it(
  'a worker stopped after authorization leaves the notice for operators and out of the ordinary batch',
  rlsRun(async ({ admin }) => {
    const real = Date.now();
    await seedMember(admin, tenantA, 'stranded', new Date(real + 10 * DAY));
    await seedMember(admin, tenantA, 'ordinary', new Date(real + 11 * DAY));
    await openSwitch(admin, tenantA);
    const { queueMembershipRenewalNotices, runMembershipRenewalNotices } = await import('./index');
    const { listRenewalNoticesNeedingAttention } = await import('./index');
    const provider = stubProvider();
    const authority = paymentPortTestScheduledAuthority(tenantA);
    await queueMembershipRenewalNotices(authority, new Date());
    // The stranded notice is the oldest, so it sorts first under a batch limit of one.
    await stageRow(
      admin,
      () =>
        admin`update membership_renewal_notices set next_attempt_at = now() - interval '1 hour'
      where member_user_id = 'stranded'`
    );

    // The real worker is interrupted after the authorization committed and before transport.
    transportHook.beforeSend = async () => {
      transportHook.beforeSend = null;
      throw new Error('process stopped');
    };
    const first = await runMembershipRenewalNotices(authority, jobDeps(), { limit: 1 });
    expect(first.sent).toBe(0);
    expect(provider).not.toHaveBeenCalled();
    const stranded = (await notices(admin)).find(row => row.member_user_id === 'stranded')!;
    expect(stranded).toMatchObject({ state: 'claimed', attempts: 1 });
    const [authorization] = await admin<{ authorized: boolean }[]>`
    select authorized_at is not null as authorized from membership_renewal_notices
    where id = ${stranded.id}`;
    expect(authorization.authorized).toBe(true);

    // Its lease runs out. It is still the oldest notice, yet it neither blocks the batch of one
    // nor is sent again: the ordinary notice goes out.
    await stageRow(
      admin,
      () =>
        admin`update membership_renewal_notices set lease_until = now() - interval '1 minute'
      where member_user_id = 'stranded'`
    );
    const second = await runMembershipRenewalNotices(authority, jobDeps(), { limit: 1 });
    expect(second).toMatchObject({ sent: 1, failed: 0, held: 0 });
    expect(provider.sentTo()).toEqual(['ordinary@example.test']);
    expect((await notices(admin)).find(row => row.id === stranded.id)).toMatchObject({
      state: 'claimed',
      attempts: 1,
    });

    const staff = paymentPortTestSession(tenantA, 'staff-1', 'staff');
    expect(await listRenewalNoticesNeedingAttention(staff)).toEqual([
      expect.objectContaining({ kind: 'needs_reconciliation', memberUserId: 'stranded' }),
    ]);
    // Only staff or a tenant administrator may read it; scheduled work and members may not.
    await expectDenied(listRenewalNoticesNeedingAttention(authority), /./);
    await expectDenied(
      listRenewalNoticesNeedingAttention(paymentPortTestSession(tenantA, 'm', 'member')),
      /./
    );
    // Only scheduled work enqueues.
    await expectDenied(queueMembershipRenewalNotices(staff, new Date()), /./);
  }),
  120_000
);
