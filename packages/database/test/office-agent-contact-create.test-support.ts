import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';

import { eq } from 'drizzle-orm';
import {
  agentClients,
  auditLog,
  branches,
  notifications,
  officeAgentContactRequests as requests,
  user,
} from '../src/schema';
import type { TenantAuthority } from '../src/tenant-authority';
import { raceAgainstHeldWrite } from './activity-access-rls.support';
import { runSequentially } from './in-order';
import {
  getCreateReceipts,
  withCreateCleanup,
  withOtherOfficeCase,
  withSecondMemberCase,
  type CreateActors,
} from './office-agent-contact-create.fixture';
import { KS_TENANT_ID, type S8RestrictedSession } from './s8-claim-restricted-rls.fixture';

type AdminTx = Parameters<Parameters<S8RestrictedSession['adminDb']['transaction']>[0]>[0];

export async function verifyContactCreateWitnesses(
  t: TestContext,
  session: S8RestrictedSession,
  principals: { office: TenantAuthority; manager: TenantAuthority },
  actors: CreateActors
) {
  const { adminDb, fixture } = session;
  const [{ requestAgentContact, listOfficeAgentContactRequests }, { revokeAgentClientReadScope }] =
    await Promise.all([
      import('../../domain-claims/src/office-agent-contact'),
      import('../../domain-membership-billing/src/ownership-attribution'),
    ]);
  const caseId = fixture.ks.claimId;
  const receipts = () => getCreateReceipts(adminDb, actors);
  const refused = { success: false, error: 'not_found' };

  await t.test('a current office lead can create through the real command', async () => {
    await withCreateCleanup(adminDb, actors, async () => {
      const result = await requestAgentContact(principals.manager, {
        caseId,
        createKey: randomUUID(),
      });
      assert.ok(result.success);
      const [row] = await adminDb.select().from(requests).where(eq(requests.id, result.requestId));
      assert.ok(row);
      assert.equal(row.requestedByUserId, actors.manager);
      assert.equal(row.officeBranchId, actors.office);
      const [audit] = await adminDb
        .select()
        .from(auditLog)
        .where(eq(auditLog.entityId, result.requestId));
      assert.equal(audit?.actorId, actors.manager);
      assert.equal(audit?.action, 'office_agent_contact_requested');
      const [notice] = await adminDb
        .select()
        .from(notifications)
        .where(eq(notifications.id, row.agentNoticeId));
      assert.equal(notice?.userId, actors.agent);
    });
  });

  await t.test(
    'a create key cannot be replayed for an otherwise eligible different member or office',
    async () => {
      await withCreateCleanup(adminDb, actors, async () => {
        const createKey = randomUUID();
        const first = await requestAgentContact(principals.office, { caseId, createKey });
        assert.ok(first.success);
        assert.deepEqual(
          await requestAgentContact(principals.office, { caseId, createKey }),
          first
        );
        const recorded = await receipts();
        const refuseReplay = async (differentCaseId: string, authority: TenantAuthority) => {
          assert.equal(
            (await listOfficeAgentContactRequests(authority, { caseId: differentCaseId })).success,
            true,
            'the alternate case is itself eligible'
          );
          assert.deepEqual(
            await requestAgentContact(authority, { caseId: differentCaseId, createKey }),
            refused
          );
          assert.deepEqual(await receipts(), recorded);
        };
        await withSecondMemberCase(session, actors, otherCaseId =>
          refuseReplay(otherCaseId, principals.office)
        );
        await withOtherOfficeCase(session, actors, refuseReplay);
        assert.deepEqual(
          await requestAgentContact(principals.office, { caseId, createKey }),
          first
        );
      });
    }
  );

  const competingAttribution = fixture.newId('contact_competing_attribution');
  const cases = [
    {
      label: 'staff role loss',
      hold: (tx: AdminTx) =>
        tx.update(user).set({ role: 'member' }).where(eq(user.id, actors.staff)),
      restore: () => adminDb.update(user).set({ role: 'staff' }).where(eq(user.id, actors.staff)),
    },
    {
      label: 'office branch closure',
      hold: (tx: AdminTx) =>
        tx.update(branches).set({ isActive: false }).where(eq(branches.id, actors.office)),
      restore: () =>
        adminDb.update(branches).set({ isActive: true }).where(eq(branches.id, actors.office)),
    },
    {
      label: 'attribution revocation',
      hold: (tx: AdminTx) =>
        revokeAgentClientReadScope(tx, { tenantId: KS_TENANT_ID, memberId: fixture.ks.userId }),
      restore: () =>
        adminDb
          .update(agentClients)
          .set({ status: 'active' })
          .where(eq(agentClients.id, actors.attribution)),
    },
    {
      label: 'competing active attribution insertion',
      hold: (tx: AdminTx) =>
        tx.insert(agentClients).values({
          id: competingAttribution,
          tenantId: KS_TENANT_ID,
          agentId: actors.otherAgent,
          memberId: fixture.ks.userId,
          status: 'active',
        }),
      restore: () => adminDb.delete(agentClients).where(eq(agentClients.id, competingAttribution)),
    },
  ];
  await runSequentially(cases, async ({ label, hold, restore }) => {
    await t.test(
      `real create waits for concurrent ${label} and refuses without side effects`,
      async () => {
        const before = await receipts();
        try {
          const result = await raceAgainstHeldWrite({
            adminDb,
            probe: principals.office,
            hold,
            act: () => requestAgentContact(principals.office, { caseId, createKey: randomUUID() }),
          });
          assert.deepEqual(result, refused);
          assert.deepEqual(await receipts(), before);
        } finally {
          await restore();
        }
      }
    );
  });
}
