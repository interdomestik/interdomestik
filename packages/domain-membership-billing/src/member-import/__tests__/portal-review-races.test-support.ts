import { expect } from 'vitest';
import type { DisposableClient } from '../../../../database/src/disposable-client';
import { waitForLockWaiters } from '../../../../database/test/exchange-rates-lock.fixture';
import { runSequentially } from '../../../../database/test/in-order';
import { asPrincipal } from '../../../../database/test/wp09-import.fixture';
import { decideDirect, grant } from '../../../../database/test/wp18-import.fixture';
import { BROKER, COMPANY, counts, DIRECT, type Portal } from './portal-lane.test-support';
import {
  APPROVE,
  REJECT,
  reviewFixture,
  type ReviewModule,
} from './portal-review-fixture.test-support';

/** Authority or evidence lost while a confirmed decision waits for its list, and one winner. */
export async function portalReviewRaces(
  db: DisposableClient,
  observer: DisposableClient,
  staff: Portal,
  module: ReviewModule
) {
  const { s, reviewer, submitted, choose, lists } = await reviewFixture(db, staff, module);
  const mine = reviewer(s.decider);
  const [direct] = await submitted(DIRECT);
  const [company] = await submitted(COMPANY);
  const [broker] = await submitted(BROKER);

  /** The decision passes its preflight, waits on the locked list, and `during` commits first. */
  const whileWaiting = async (
    target: typeof direct,
    choice: typeof APPROVE,
    during: () => Promise<unknown>
  ) => {
    const { retained, proof } = await choose(mine, target, choice);
    const before = await counts(observer);
    let pending: ReturnType<typeof mine.decide> | undefined;
    await db.begin(async tx => {
      const [{ pid }] = await tx`select pg_backend_pid() as pid
        from membership_import_lists where id=${target.listId} for update`;
      pending = mine.decide({ ...retained, proof, confirmed: true });
      await waitForLockWaiters(observer, pid, 1);
      await during();
    });
    const result = await pending;
    expect(await counts(observer)).toEqual(before);
    return result;
  };
  await runSequentially([APPROVE, REJECT], async choice => {
    expect(
      await whileWaiting(
        direct,
        choice,
        () => observer`update "user" set role='staff' where id=${s.decider}`
      )
    ).toMatchObject({ ok: false, code: 'forbidden' });
    await observer`update "user" set role='tenant_admin' where id=${s.decider}`;
    // A replacement for the same target is another delegation, not the confirmed one.
    expect(
      await whileWaiting(direct, choice, async () => {
        await observer`update membership_import_assignments
          set revoked_at=now(),revoked_by=${s.user} where id=${s.decide}`;
        s.decide = await grant(observer, s, s.decider, 'decision', 'direct');
      })
    ).toMatchObject({ ok: false });
    // The displayed evidence is part of the confirmation, for a rejection too.
    expect(
      await whileWaiting(
        company,
        choice,
        () => observer`update sponsor_contract_years set current_limit=9 where id=${s.year}`
      )
    ).toEqual({ ok: false, code: 'stale' });
    await observer`update sponsor_contract_years set current_limit=10 where id=${s.year}`;
  });

  // Another delegate decides on an independent connection while this approval waits.
  const { retained, proof } = await choose(mine, broker, APPROVE);
  const [{ id: rivalGrant }] = await observer`select id from membership_import_assignments
    where staff_user_id=${s.other} and source_key='broker'`;
  const before = await counts(observer);
  let loser: ReturnType<typeof mine.decide> | undefined;
  await asPrincipal(db, { tenant: s.tenant, actor: s.other, role: 'tenant_admin' }, async tx => {
    const [{ pid }] = await tx`select pg_backend_pid() as pid`;
    expect(await decideDirect(tx, s, broker.listId, s.other, rivalGrant, 'rejected')).toBe(true);
    loser = mine.decide({ ...retained, proof, confirmed: true });
    await waitForLockWaiters(observer, pid, 1);
  });
  // The list is decided, and without a receipt nothing says by whom.
  expect(await loser).toEqual({ ok: false, code: 'unknown' });
  const after = await counts(observer);
  for (const [name, added] of Object.entries({ decided: 1, receipts: 1, audits: 1, revisions: 0 }))
    expect(Number(after[name]) - Number(before[name]), name).toBe(added);
  // The loser learns the terminal state and neither the receipt nor the reason.
  const renewed = await mine.review({ mode: 'renew', ...retained });
  expect(renewed).toMatchObject({
    value: { status: 'decided', item: { current: 'rejected', own: null } },
  });
  expect((await lists(mine)).history.find(item => item.listId === broker.listId)?.own).toBeNull();
  expect(await counts(observer)).toEqual(after);
}
