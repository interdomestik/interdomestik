import { describe, expect, it, vi } from 'vitest';

import {
  paymentPortTestScheduledAuthority,
  waitForLockWaiters,
} from '../../../../../database/test/exchange-rates.fixture';
import { activeMember, agents, changeAgent } from './entitlement-order.test-support';
import { holdingChange, race } from './individual-sale-offer-races.test-support';
import { accepted, completed, type SaleFixture } from './individual-sales.test-support';

/**
 * The agent change writes the user, then the subscription. These cases force it to overlap with a
 * sale and with the renewal notice worker, each on its own PostgreSQL connection. A path that takes
 * the two rows the other way round ends in a deadlock (40P01) here.
 */

/** Stops the agent change between its two writes: another reader holds the subscription. */
function afterAgentChangeHoldsUser<T>(
  f: SaleFixture,
  subscriptionId: string,
  work: () => PromiseLike<T>
) {
  return race(
    f,
    holdingChange(f, tx => tx`select id from subscriptions where id = ${subscriptionId} for share`),
    async reader => {
      const change = changeAgent(f);
      await waitForLockWaiters(f.admin, reader, 1);
      return Promise.all([change, work()]);
    },
    { waiters: 2 }
  );
}

/** A row the agent change writes (`active`) and that covers nobody, so the sale is recorded. */
async function endedMember(fixture: () => Promise<SaleFixture>) {
  const { f, id } = await activeMember(fixture);
  await f.admin`update subscriptions set current_period_end = now() - interval '1 day'
    where id = ${id}`;
  return { f, id, input: accepted(await f.sellable(), { memberUserId: f.member.id }) };
}

async function queuedNotice(fixture: () => Promise<SaleFixture>) {
  const { f, id } = await activeMember(fixture);
  await f.admin`update subscriptions set current_period_end = now() + interval '10 days'
    where id = ${id}`;
  await f.admin`insert into user_locale_preferences (user_id, tenant_id, locale)
    values (${f.member.id}, ${f.tenantId}, 'sq')`;
  await f.admin`insert into tenant_settings (id, tenant_id, category, key, value)
    values (${`ts-${f.tenantId}`}, ${f.tenantId}, 'communications', 'membership_renewal_notice',
      ${JSON.stringify({ enabled: true })}::jsonb)`;
  const { queueMembershipRenewalNotices } = await import('../../../renewal-notices');
  const { createExpiryDeliveryWorker } = await import('../../../expiry-deliveries');
  const authority = paymentPortTestScheduledAuthority(f.tenantId);
  expect(await queueMembershipRenewalNotices(authority, new Date())).toEqual({
    disabled: false,
    queued: 1,
  });
  const [notice] = await f.admin<{ id: string }[]>`
    select id from membership_renewal_notices where tenant_id = ${f.tenantId}`;
  const render = vi.fn(() => ({ subject: 's', html: '<p>h</p>', text: 't' }));
  const worker = createExpiryDeliveryWorker({
    transport: 'resend',
    timeoutMs: 500,
    finishReserveMs: 1000,
    render,
  });
  return { f, id, authority, noticeId: notice.id, render, worker };
}

async function noticeOfFormerMember(fixture: () => Promise<SaleFixture>) {
  const { f, id, authority, noticeId, render, worker } = await queuedNotice(fixture);
  const claimed = await worker.claim(authority, noticeId);
  if (!claimed.ok) throw new Error(`The notice was not claimed: ${claimed.code}`);
  await f.admin`update "user" set role = 'staff' where id = ${f.member.id}`;
  return { f, id, render, dispatch: () => worker.dispatch(authority, claimed.claim) };
}

export function registerAgentChangeOrderCases(fixture: () => Promise<SaleFixture>) {
  describe('lock order of a sale, a renewal notice and an agent change', () => {
    it('records a sale after an agent change that already holds the user', async () => {
      const { f, id, input } = await endedMember(fixture);
      const { second } = await afterAgentChangeHoldsUser(f, id, () => f.sale(input));
      expect(second).toMatchObject([{ success: true }, { ok: true }]);
      expect(await f.counts(input.operationKey)).toEqual(completed);
      expect(await agents(f)).toEqual({ member: f.agent.id, subscription: f.agent.id });
    });

    it('lets an agent change wait for a sale stopped after its person locks', async () => {
      const { f, input } = await endedMember(fixture);
      // The rate book is the next lock of the sale after the buyer's user and subscription.
      const { second } = await race(
        f,
        holdingChange(
          f,
          tx => tx`select id from exchange_rate_books where id = ${f.bookId} for update`
        ),
        async holder => {
          const sale = f.sale(input);
          await waitForLockWaiters(f.admin, holder, 1);
          return Promise.all([sale, changeAgent(f)]);
        },
        { waiters: 2 }
      );
      expect(second).toMatchObject([{ ok: true }, { success: true }]);
      expect(await f.counts(input.operationKey)).toEqual(completed);
      expect(await agents(f)).toEqual({ member: f.agent.id, subscription: f.agent.id });
    });

    it('claims a renewal notice after an agent change that already holds the user', async () => {
      const { f, id, authority, noticeId, worker } = await queuedNotice(fixture);
      const { second } = await afterAgentChangeHoldsUser(f, id, () =>
        worker.claim(authority, noticeId)
      );
      expect(second).toMatchObject([{ success: true }, { ok: true }]);
      expect(await agents(f)).toEqual({ member: f.agent.id, subscription: f.agent.id });
    });

    it('decides the send of a notice after an agent change that already holds the user', async () => {
      const { f, id, authority, noticeId, render, worker } = await queuedNotice(fixture);
      const claimed = await worker.claim(authority, noticeId);
      if (!claimed.ok) throw new Error(`The notice was not claimed: ${claimed.code}`);
      const { second } = await afterAgentChangeHoldsUser(f, id, () =>
        worker.dispatch(authority, claimed.claim)
      );
      // The change rewrote the member's row, so the worker records that and sends nothing. It is a
      // stored decision, not the operational failure an aborted transaction gives.
      expect(second).toMatchObject([{ success: true }, { ok: false, code: 'recipient_changed' }]);
      expect(render).not.toHaveBeenCalled();
      expect(await agents(f)).toEqual({ member: f.agent.id, subscription: f.agent.id });
    });

    it('decides a notice without waiting for the row of a person who is no longer a member', async () => {
      const { f, dispatch, render } = await noticeOfFormerMember(fixture);
      let decided: unknown;
      await holdingChange(
        f,
        tx => tx`select id from "user" where id = ${f.member.id} for update`
      )(async holder => {
        decided = await Promise.race([
          dispatch(),
          waitForLockWaiters(f.admin, holder, 1).then(() => 'waited for the held user row'),
        ]);
      });
      expect(decided).toMatchObject({ ok: false, code: 'recipient_missing' });
      expect(render).not.toHaveBeenCalled();
    });

    it('never asks for the user row after the subscription when the person is a member again', async () => {
      const { f, id, dispatch, render } = await noticeOfFormerMember(fixture);
      let decision: ReturnType<typeof dispatch> | undefined;
      try {
        await holdingChange(
          f,
          tx => tx`select id from subscriptions where id = ${id} for update`
        )(async holder => {
          decision = dispatch();
          await waitForLockWaiters(f.admin, holder, 1);
          await f.admin`update "user" set role = 'member' where id = ${f.member.id}`;
        });
        // Reading the user again here would find the member and answer recipient_changed.
        expect(await decision).toMatchObject({ ok: false, code: 'recipient_missing' });
        expect(render).not.toHaveBeenCalled();
      } finally {
        await Promise.allSettled([decision]);
      }
    });
  });
}
