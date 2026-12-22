import {
  restricted,
  waitForLockWaiters,
} from '../../../../../database/test/exchange-rates.fixture';
import type { TenantTransaction } from '@interdomestik/database';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  seatAdmission,
  seedCompanySeat,
  seedIndividualSubscription,
} from './individual-sale-coverage.test-support';
import { holdingChange, race, saleScope } from './individual-sale-offer-races.test-support';
import type { SaleFixture } from './individual-sales.test-support';

const required = { ok: false, code: 'MEMBERSHIP_REQUIRED' };

async function lockIn(tx: TenantTransaction, tenantId: string, userId: string) {
  const { lockEntitlementInTx } = await import('../../../subscription');
  return lockEntitlementInTx(tx, tenantId, userId);
}

const entitlement = (f: SaleFixture, who = f.owner, tenantId = f.tenantId, userId = f.member.id) =>
  saleScope(f, who, tx => lockIn(tx, tenantId, userId));

const holdingEntitlement = (f: SaleFixture) => (hold: (pid: number) => Promise<void>) =>
  saleScope(f, f.owner, async tx => {
    const [{ pid }] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
    const result = await lockIn(tx, f.tenantId, f.member.id);
    await hold(pid);
    return result;
  });

const setStatus = (f: SaleFixture, id: string, status: string) =>
  holdingChange(
    f,
    tx => tx`update subscriptions set status = ${status} where id = ${id} returning status`
  );

/**
 * A first active subscription that commits between the member write's lock and its coverage read:
 * the read waits for a table only it touches, and a new statement then sees the committed row.
 */
const firstSubscription = (f: SaleFixture) => (hold: (pid: number) => Promise<void>) =>
  f.peer.begin(async tx => {
    const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
    await tx`lock table sponsor_handover_intents in access exclusive mode`;
    await tx`insert into subscriptions (id, tenant_id, user_id, status, plan_id)
      values (${f.member.id}, ${f.tenantId}, ${f.member.id}, 'active', 'basic')`;
    await hold(pid);
  });

/**
 * lockEntitlementInTx under the restricted role. The file runs with a pool of one, so a second
 * connection taken inside the write transaction would hang here.
 */
export function registerEntitlementLockCases(fixture: () => Promise<SaleFixture>) {
  describe('locked entitlement of a member write', () => {
    it('admits an active subscription and a covered seat, and refuses a member without either', async () => {
      const uncovered = await fixture();
      expect(await entitlement(uncovered)).toEqual(required);
      const id = await seedIndividualSubscription(uncovered, 'active');
      expect(await entitlement(uncovered)).toMatchObject({
        ok: true,
        membership: { source: 'subscription', subscription: { id } },
      });

      const seated = await fixture();
      const entryId = await seedCompanySeat(seated);
      expect(await entitlement(seated)).toEqual(required);
      await seatAdmission(seated, entryId);
      expect(await entitlement(seated)).toMatchObject({
        ok: true,
        membership: { source: 'sponsor', entryId },
      });
    });

    it('refuses across tenants in both directions, also with an injected tenant id', async () => {
      const f = await fixture();
      await seedIndividualSubscription(f, 'active');
      await f.admin`insert into subscriptions (id, tenant_id, user_id, status, plan_id)
        values (${f.foreignMember.id}, ${f.otherTenantId}, ${f.foreignMember.id}, 'active', 'basic')`;
      const cases = [
        [f.foreignOwner, f.otherTenantId, f.member.id],
        [f.foreignOwner, f.tenantId, f.member.id],
        [f.owner, f.tenantId, f.foreignMember.id],
        [f.owner, f.otherTenantId, f.foreignMember.id],
      ] as const;
      for (const [who, tenantId, userId] of cases) {
        expect(await entitlement(f, who, tenantId, userId)).toEqual(required);
      }
      expect(
        await entitlement(f, f.foreignOwner, f.otherTenantId, f.foreignMember.id)
      ).toMatchObject({ ok: true });
    });

    it.each([
      ['canceled', 'active', required],
      ['active', 'canceled', { ok: true }],
    ] as const)(
      'waits for a change to %s and judges the committed row',
      async (next, before, expected) => {
        const f = await fixture();
        const id = await seedIndividualSubscription(f, before);
        const { second } = await race(f, setStatus(f, id, next), () => entitlement(f));
        expect(second).toMatchObject(expected);
      }
    );

    it('makes a cancellation wait until the member write is over', async () => {
      const f = await fixture();
      const id = await seedIndividualSubscription(f, 'active');
      const { first, second } = await race(f, holdingEntitlement(f), () =>
        restricted(
          f.peer,
          f.tenantId,
          tx => tx`update subscriptions set status = 'canceled' where id = ${id} returning status`
        )
      );
      expect(first).toMatchObject({ ok: true });
      expect(second).toEqual([{ status: 'canceled' }]);
      expect(await entitlement(f)).toEqual(required);
    });

    it('holds a first subscription committed between its lock and its read until the write is over', async () => {
      const f = await fixture();
      const { second } = await race(f, firstSubscription(f), () =>
        saleScope(f, f.owner, async tx => {
          const [{ pid }] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
          const result = await lockIn(tx, f.tenantId, f.member.id);
          const cancelled = Promise.resolve(
            restricted(
              f.peer,
              f.tenantId,
              peer => peer`update subscriptions set status = 'canceled'
                where user_id = ${f.member.id} returning status`
            )
          );
          // Without the row lock the cancellation commits here, before the member's write.
          await Promise.race([waitForLockWaiters(f.admin, pid, 1), cancelled]);
          const [row] = await tx.execute<{ status: string }>(
            sql`select status from subscriptions where user_id = ${f.member.id}`
          );
          return { result, atWrite: row?.status, cancelled: { done: cancelled } };
        })
      );
      expect(second.result).toMatchObject({ ok: true, membership: { source: 'subscription' } });
      expect(second.atWrite).toBe('active');
      expect(await second.cancelled.done).toEqual([{ status: 'canceled' }]);
      expect(await entitlement(f)).toEqual(required);
    });

    it('makes a change of the covering roster entry wait until the member write is over', async () => {
      const f = await fixture();
      const entryId = await seedCompanySeat(f);
      await seatAdmission(f, entryId);
      const { first } = await race(f, holdingEntitlement(f), () =>
        restricted(
          f.peer,
          f.tenantId,
          tx => tx`select id from sponsor_roster_entries where id = ${entryId} for update`
        )
      );
      expect(first).toMatchObject({ ok: true, membership: { source: 'sponsor' } });
    });
  });
}
