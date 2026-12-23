import { expect, it, vi } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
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
import { skopjeDate, skopjeDayStart } from '../port/calendar';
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

/**
 * The database clock and its Skopje day. The day must not change during the case, so within the
 * last three minutes before midnight it waits for the next day.
 */
async function databaseDay(admin: Parameters<typeof openSwitch>[0]) {
  const read = async () => {
    const [row] = await admin<{ ms: string }[]>`
      select floor(extract(epoch from clock_timestamp()) * 1000)::text as ms`;
    return Number(row.ms);
  };
  let now = await read();
  const left = skopjeDayStart(skopjeDate(new Date(now)), 1).getTime() - now;
  if (left < 180_000) {
    await new Promise(resolve => setTimeout(resolve, left + 1000));
    now = await read();
  }
  return skopjeDate(new Date(now));
}

it(
  'sends on the last covered day and never after it, although an older row still gives access',
  rlsRun(async ({ admin }) => {
    const today = await databaseDay(admin);
    const yesterday = skopjeDate(new Date(skopjeDayStart(today).getTime() - 1));
    const laterToday = new Date(skopjeDayStart(today, 1).getTime() - 1000);
    const tomorrowMidday = new Date(skopjeDayStart(today, 1).getTime() + DAY / 2);
    // An end at a clock time today: yesterday was the last covered day, access lasts until then.
    for (const member of ['past-queued', 'past-claimed']) {
      await seedMember(admin, tenantA, member, laterToday);
    }
    await seedMember(admin, tenantA, 'last-day', tomorrowMidday);
    await openSwitch(admin, tenantA);
    const insert = (member: string, periodEnd: string) => {
      const subscriptionId = `sub-${member}`;
      return admin`insert into membership_renewal_notices
        (id, tenant_id, member_user_id, subscription_id, period_end)
        values (${member}, ${tenantA}, ${member}, ${subscriptionId}, ${periodEnd}::date)`;
    };
    await insert('past-queued', yesterday);
    await insert('past-claimed', today);
    await insert('last-day', today);
    const find = async (member: string) =>
      (await notices(admin)).find(row => row.member_user_id === member)!;
    const move = async (member: string, end: Date, periodEnd: string) => {
      const { id } = await find(member);
      await admin`update subscriptions set current_period_end = ${end.toISOString()}::timestamp
        where user_id = ${member}`;
      await stageRow(
        admin,
        () => admin`update membership_renewal_notices set period_end = ${periodEnd}::date
          where id = ${id}`
      );
    };

    const { createExpiryDeliveryWorker } = await import('../expiry-deliveries');
    const provider = stubProvider();
    const authority = paymentPortTestScheduledAuthority(tenantA);
    const worker = createExpiryDeliveryWorker({
      transport: 'resend',
      timeoutMs: 500,
      finishReserveMs: 1000,
      render: () => ({ subject: 's', html: '<p>h</p>', text: 't' }),
    });
    const refused = { ok: false, code: 'period_unavailable' };

    // Claim: the day has passed, the instant has not.
    expect(await worker.claim(authority, (await find('past-queued')).id)).toEqual(refused);

    // Authorization: claimed on the last covered day, and the day passes before the send.
    await move('past-claimed', tomorrowMidday, today);
    const claim = await worker.claim(authority, (await find('past-claimed')).id);
    if (!claim.ok) throw new Error('claim failed');
    await move('past-claimed', laterToday, yesterday);
    expect(await worker.dispatch(authority, claim.claim)).toEqual(refused);
    expect(provider).not.toHaveBeenCalled();
    for (const member of ['past-queued', 'past-claimed']) {
      expect(await find(member)).toMatchObject({
        state: 'skipped',
        last_error_code: 'period_ended',
      });
    }

    // On the last covered day itself the notice still goes out.
    const live = await worker.claim(authority, (await find('last-day')).id);
    if (!live.ok) throw new Error('claim failed');
    expect(await worker.dispatch(authority, live.claim)).toEqual({ ok: true, state: 'sent' });
    expect(provider.sentTo()).toEqual(['last-day@example.test']);
  }),
  400_000
);
