import { expect, it } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import {
  type Admin,
  DAY,
  deferred,
  jobDeps,
  notices,
  openSwitch,
  seedMember,
  stubProvider,
  tenantA,
  until,
  restoreStubsAfterEach,
  rlsRun,
} from './__tests__/renewal-notices.test-support';

restoreStubsAfterEach();

const waitMs = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const WORKER_OPTIONS = {
  transport: 'resend',
  timeoutMs: 500,
  finishReserveMs: 1000,
  render: () => ({ subject: 's', html: '<p>h</p>', text: 't' }),
} as const;

/** A second connection (not the admin one, which polls meanwhile) takes the notice row lock and applies `work` before it lets go. */
async function holdNotice(admin: Admin, id: string, work: (tx: Admin) => Promise<void>) {
  const acquired = deferred();
  const proceed = deferred();
  const done = admin.begin(async tx => {
    await tx`select id from membership_renewal_notices where id = ${id} for update`;
    acquired.release();
    await proceed.promise;
    await work(tx as unknown as Admin);
  });
  await acquired.promise;
  return { proceed: proceed.release, done };
}

it(
  'a stale candidate waits for the notice lock and then leaves an authorized or finished notice alone',
  rlsRun(async ({ admin, peer }) => {
    const real = Date.now();
    for (const member of ['stale-auth', 'stale-sent', 'post-cancel', 'post-renewed']) {
      await seedMember(admin, tenantA, member, new Date(real + 10 * DAY));
    }
    await openSwitch(admin, tenantA);
    const { createExpiryDeliveryWorker } = await import('../expiry-deliveries');
    const { queueMembershipRenewalNotices, runMembershipRenewalNotices } = await import('./index');
    const provider = stubProvider();
    const authority = paymentPortTestScheduledAuthority(tenantA);
    await queueMembershipRenewalNotices(authority, new Date());
    const idOf = async (member: string) =>
      (await notices(admin)).find(row => row.member_user_id === member)!.id;
    const worker = createExpiryDeliveryWorker(WORKER_OPTIONS);

    const claim =
      "state = 'claimed', attempts = 1, lease_token = gen_random_uuid(), lease_until = now() + interval '10 minutes'";
    const authorize = "authorized_at = now(), transport_deadline = now() + interval '1 minute'";
    const sent =
      "state = 'sent', terminal_at = now(), lease_token = null, lease_until = null, authorized_at = null, transport_deadline = null";
    const cases = [
      { member: 'stale-auth', steps: [claim, authorize], expected: 'claimed' },
      { member: 'stale-sent', steps: [claim, authorize, sent], expected: 'sent' },
    ];
    for (const { member, steps, expected } of cases) {
      const id = await idOf(member);
      // The stale candidate (it was due when the list was read) reaches the notice lock while
      // another connection holds it: it must wait, not read the old state.
      const held = await holdNotice(peer, id, async tx => {
        for (const step of steps) {
          // The holder of the live lease presents its token with every write after the claim.
          const proof =
            step !== claim
              ? `, finish_lease = (select lease_token from membership_renewal_notices where id = '${id}')`
              : '';
          await tx.unsafe(
            `update membership_renewal_notices set ${step}${proof} where id = '${id}'`
          );
        }
        await tx.unsafe(`update subscriptions set cancel_at_period_end = true
        where user_id = '${member}'`);
      });
      const stale = worker.claim(authority, id);
      await until(async () => {
        const [waiting] = await admin<{ n: number }[]>`
        select count(*)::int as n from pg_stat_activity
        where wait_event_type = 'Lock' and query ilike '%membership_renewal_notices%for update%'`;
        return waiting.n >= 1;
      });
      expect(await Promise.race([stale, waitMs(300).then(() => 'still waiting')])).toBe(
        'still waiting'
      );
      held.proceed();
      await held.done;
      expect(await stale).toEqual({ ok: false, code: 'period_unavailable' });
      const row = (await notices(admin)).find(r => r.id === id)!;
      expect(row).toMatchObject({ state: expected, attempts: 1, last_error_code: null });
      const [authorization] = await admin<{ authorized: boolean }[]>`
      select authorized_at is not null as authorized from membership_renewal_notices
      where id = ${id}`;
      expect(authorization.authorized).toBe(expected === 'claimed');
    }

    // Cancelled or renewed after the notice was queued, and not yet authorized: skipped.
    await admin`update subscriptions set cancel_at_period_end = true where user_id = 'post-cancel'`;
    await admin`update subscriptions set current_period_end = ${new Date(real + 400 * DAY).toISOString()}::timestamp
    where user_id = 'post-renewed'`;
    const summary = await runMembershipRenewalNotices(authority, jobDeps());
    expect(summary.sent).toBe(0);
    expect(provider).not.toHaveBeenCalled();
    const final = Object.fromEntries(
      (await notices(admin)).map(r => [r.member_user_id, [r.state, r.last_error_code]])
    );
    expect(final['post-cancel']).toEqual(['skipped', 'cancelled']);
    expect(final['post-renewed']).toEqual(['skipped', 'period_changed']);
    expect(final['stale-auth']).toEqual(['claimed', null]);
    expect(final['stale-sent']).toEqual(['sent', null]);
  }),
  120_000
);
