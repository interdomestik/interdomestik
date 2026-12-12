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
  'an ambiguous provider answer stays authorized and is never requeued or sent again',
  rlsRun(async ({ admin }) => {
    const real = Date.now();
    await seedMember(admin, tenantA, 'ambiguous', new Date(real + 10 * DAY));
    await openSwitch(admin, tenantA);
    const { queueMembershipRenewalNotices, runMembershipRenewalNotices } = await import('./index');
    const { listRenewalNoticesNeedingAttention } = await import('./index');
    // A 500 may have been accepted by the provider; a 429 is a definite refusal.
    const provider = stubProvider(() => 500);
    const authority = paymentPortTestScheduledAuthority(tenantA);
    await queueMembershipRenewalNotices(authority, new Date());

    const first = await runMembershipRenewalNotices(authority, jobDeps());
    expect(first).toMatchObject({ sent: 0, failed: 0, held: 1 });
    const [held] = await notices(admin);
    expect(held).toMatchObject({
      state: 'claimed',
      attempts: 1,
      last_error_code: 'resend_ambiguous',
    });
    const [authorization] = await admin<{ authorized: boolean }[]>`
    select authorized_at is not null as authorized from membership_renewal_notices`;
    expect(authorization.authorized).toBe(true);

    // Even with its lease and retry time long past, it is never retried or sent again.
    await stageRow(
      admin,
      () =>
        admin`update membership_renewal_notices set lease_until = now() - interval '1 hour',
      next_attempt_at = now() - interval '1 day'`
    );
    const second = await runMembershipRenewalNotices(authority, jobDeps());
    expect(second.sent).toBe(0);
    expect(provider).toHaveBeenCalledOnce();
    expect((await notices(admin))[0]).toMatchObject({
      state: 'claimed',
      attempts: 1,
      last_error_code: 'resend_ambiguous',
    });
    const staff = paymentPortTestSession(tenantA, 'staff-1', 'staff');
    expect(await listRenewalNoticesNeedingAttention(staff)).toEqual([
      expect.objectContaining({
        kind: 'needs_reconciliation',
        lastErrorCode: 'resend_ambiguous',
      }),
    ]);
  }),
  120_000
);
