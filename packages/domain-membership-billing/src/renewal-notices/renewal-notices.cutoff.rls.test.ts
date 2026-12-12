import { expect, it, vi } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import {
  DAY,
  jobDeps,
  notices,
  openSwitch,
  seedMember,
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

const closeSwitch = (admin: Parameters<typeof openSwitch>[0]) =>
  admin`update tenant_settings set value = ${JSON.stringify({ enabled: false })}::jsonb
    where tenant_id = ${tenantA} and key = 'membership_renewal_notice'`;

it(
  'closing the switch stops a send before authorization; an authorized send may still be handed off',
  rlsRun(async ({ admin }) => {
    const real = Date.now();
    await seedMember(admin, tenantA, 'before-auth', new Date(real + 10 * DAY));
    await seedMember(admin, tenantA, 'after-auth', new Date(real + 11 * DAY));
    await openSwitch(admin, tenantA);
    const { createExpiryDeliveryWorker } = await import('../expiry-deliveries');
    const { queueMembershipRenewalNotices, runMembershipRenewalNotices } = await import('./index');
    const provider = stubProvider();
    const authority = paymentPortTestScheduledAuthority(tenantA);
    await queueMembershipRenewalNotices(authority, new Date());
    const rows = await notices(admin);
    const before = rows.find(row => row.member_user_id === 'before-auth')!;

    // Disable before authorization => no send.
    const worker = createExpiryDeliveryWorker({
      transport: 'resend',
      timeoutMs: 500,
      finishReserveMs: 1000,
      render: () => ({ subject: 's', html: '<p>h</p>', text: 't' }),
    });
    const claim = await worker.claim(authority, before.id);
    expect(claim).toMatchObject({ ok: true });
    await closeSwitch(admin);
    if (!claim.ok) throw new Error('claim failed');
    expect(await worker.dispatch(authority, claim.claim)).toEqual({
      ok: false,
      code: 'gate_closed',
    });
    expect(provider).not.toHaveBeenCalled();
    expect(await runMembershipRenewalNotices(authority, jobDeps())).toMatchObject({
      disabled: true,
      sent: 0,
    });
    expect(provider).not.toHaveBeenCalled();

    // Disable after authorization => the already-authorized notice is handed off once.
    await admin`update tenant_settings set value = ${JSON.stringify({ enabled: true })}::jsonb
    where tenant_id = ${tenantA}`;
    // The close commits after the authorization committed and before the transport call.
    transportHook.beforeSend = async () => {
      transportHook.beforeSend = null;
      await closeSwitch(admin);
    };
    const summary = await runMembershipRenewalNotices(authority, jobDeps());
    expect(summary.sent).toBe(1);
    expect(provider.sentTo()).toEqual(['after-auth@example.test']);
    expect((await notices(admin)).find(row => row.member_user_id === 'after-auth')).toMatchObject({
      state: 'sent',
    });
    // From now on the closed switch sends nothing more.
    expect(await runMembershipRenewalNotices(authority, jobDeps())).toMatchObject({
      disabled: true,
    });
    expect(provider).toHaveBeenCalledOnce();
  }),
  120_000
);
