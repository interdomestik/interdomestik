import type { TenantTransaction } from '@interdomestik/database';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  runtimeRole,
  waitForLockWaiters,
} from '../../../../../database/test/exchange-rates.fixture';
import { seedIndividualSubscription } from './individual-sale-coverage.test-support';
import { holdingChange, race, saleScope } from './individual-sale-offer-races.test-support';
import type { SaleFixture } from './individual-sales.test-support';

/** The real agent change: it updates the user, then the subscription, then the agent link. */
export async function changeAgent(f: SaleFixture) {
  const { updateUserAgentCore } =
    await import('../../../../../domain-users/src/admin/update-user-agent');
  return updateUserAgentCore({
    session: { user: { id: f.owner.id, role: f.owner.role, tenantId: f.tenantId } },
    authority: f.owner.authority,
    userId: f.member.id,
    agentId: f.agent.id,
  });
}

/** The row locks of a claim submission: the entitlement first, the notified member later. */
async function submitLocks(
  f: SaleFixture,
  tx: TenantTransaction,
  between?: () => Promise<void>
): Promise<unknown> {
  // Loaded here: the database module may only load after the file declares its pool.
  const { lockEntitlementInTx } = await import('../../../subscription');
  const { lockClaimNotificationRecipient } =
    await import('@interdomestik/domain-communications/notification-deliveries');
  const result = await lockEntitlementInTx(tx, f.tenantId, f.member.id);
  await between?.();
  const recipient = await lockClaimNotificationRecipient(tx, f.tenantId, f.member.id);
  expect(recipient?.id).toBe(f.member.id);
  return result;
}

export async function activeMember(fixture: () => Promise<SaleFixture>) {
  const f = await fixture();
  await f.admin.unsafe(`grant update (agent_id) on subscriptions to "${runtimeRole}"`);
  await f.admin.unsafe(`grant select, update (status) on agent_clients to "${runtimeRole}"`);
  return { f, id: await seedIndividualSubscription(f, 'active') };
}

export const agents = async (f: SaleFixture) =>
  (
    await f.admin`select u."agentId" as member, s.agent_id as subscription
      from "user" u join subscriptions s on s.user_id = u.id where u.id = ${f.member.id}`
  )[0];

export function registerEntitlementOrderCases(fixture: () => Promise<SaleFixture>) {
  describe('lock order of a member write and an agent change', () => {
    it('lets a submission that started first finish, then the agent change', async () => {
      const { f } = await activeMember(fixture);
      const { first, second } = await race(
        f,
        hold =>
          saleScope(f, f.member, async tx => {
            const [{ pid }] = await tx.execute<{ pid: number }>(
              sql`select pg_backend_pid() as pid`
            );
            return submitLocks(f, tx, () => hold(pid));
          }),
        () => changeAgent(f)
      );
      expect(first).toMatchObject({ ok: true });
      expect(second).toEqual({ success: true });
      expect(await agents(f)).toEqual({ member: f.agent.id, subscription: f.agent.id });
    });

    it('lets an agent change that holds the user finish, then the submission', async () => {
      const { f, id } = await activeMember(fixture);
      // Another reader of the subscription stops the change between its two updates.
      const { second } = await race(
        f,
        holdingChange(f, tx => tx`select id from subscriptions where id = ${id} for share`),
        async reader => {
          const change = changeAgent(f);
          await waitForLockWaiters(f.admin, reader, 1);
          return Promise.all([change, saleScope(f, f.member, tx => submitLocks(f, tx))]);
        },
        { waiters: 2 }
      );
      expect(second).toMatchObject([
        { success: true },
        { ok: true, membership: { subscription: { agentId: f.agent.id } } },
      ]);
    });
  });
}
