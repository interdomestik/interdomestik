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
  'redelivers after an expired lease; a refusal after authorization is held for reconciliation, never retried',
  rlsRun(async ({ admin }) => {
    const real = Date.now();
    await seedMember(admin, tenantA, 'crash-member', new Date(real + 10 * DAY));
    await seedMember(admin, tenantA, 'retry-member', new Date(real + 12 * DAY));
    await openSwitch(admin, tenantA);

    const { createExpiryDeliveryWorker } = await import('../expiry-deliveries');
    const { listRenewalNoticesNeedingAttention, queueMembershipRenewalNotices } =
      await import('./index');
    const { runMembershipRenewalNotices } = await import('./index');
    // The retry member's provider answers 429 (refused before acceptance, so retryable).
    const provider = stubProvider(to => (to.startsWith('retry-member') ? 429 : 200));
    const deps = jobDeps();
    const authority = paymentPortTestScheduledAuthority(tenantA);
    // Time passes by moving the stored timestamps back; the database clock stamps every row.
    const age = (member: string, set: string) =>
      stageRow(admin, () =>
        admin.unsafe(`update membership_renewal_notices set ${set}
        where member_user_id = '${member}'`)
      );

    // Case 1: a run stops after claiming and before sending. The live lease keeps the next
    // pass away; once it has expired the next pass delivers the notice once.
    await queueMembershipRenewalNotices(authority, new Date());
    const crash = (await notices(admin)).find(row => row.member_user_id === 'crash-member')!;
    const crashingWorker = createExpiryDeliveryWorker({
      transport: 'resend',
      timeoutMs: 500,
      finishReserveMs: 1000,
      render: () => ({ subject: 's', html: '<p>h</p>', text: 't' }),
    });
    expect(await crashingWorker.claim(authority, crash.id)).toMatchObject({ ok: true });
    const crashRow = async () => (await notices(admin)).find(row => row.id === crash.id)!;
    expect(await crashRow()).toMatchObject({ state: 'claimed', attempts: 1 });

    expect((await runMembershipRenewalNotices(authority, deps)).sent).toBe(0);
    expect(provider.sentTo()).not.toContain('crash-member@example.test');

    await age('crash-member', "lease_until = now() - interval '1 minute'");
    expect((await runMembershipRenewalNotices(authority, deps)).sent).toBe(1);
    expect(await crashRow()).toMatchObject({ state: 'sent', attempts: 2, lease_token: null });
    expect(provider.sentTo().filter(to => to === 'crash-member@example.test')).toHaveLength(1);

    // Case 2: a definite refusal after the authorization is held, not retried: only a path
    // outside the runtime role may requeue it. It is listed for staff and never sent again.
    const retryRow = async () =>
      (await notices(admin)).find(row => row.member_user_id === 'retry-member')!;
    expect(await retryRow()).toMatchObject({
      state: 'claimed',
      attempts: 1,
      last_error_code: 'resend_rejected',
    });
    const callsBefore = provider.mock.calls.length;
    await age(
      'retry-member',
      "next_attempt_at = now() - interval '1 day', lease_until = now() - interval '1 hour'"
    );
    await runMembershipRenewalNotices(authority, deps);
    expect(provider.mock.calls).toHaveLength(callsBefore);
    expect(provider.sentTo().filter(to => to.startsWith('retry-member'))).toHaveLength(1);
    const staff = paymentPortTestSession(tenantA, 'staff-1', 'staff');
    expect(await listRenewalNoticesNeedingAttention(staff)).toEqual([
      expect.objectContaining({
        kind: 'needs_reconciliation',
        memberUserId: 'retry-member',
        lastErrorCode: 'resend_rejected',
        provenNotSent: true,
      }),
    ]);
  }),
  180_000
);
