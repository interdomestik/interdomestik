import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';

import { and, eq, inArray, sql } from 'drizzle-orm';

import { auditLog, claims, notifications, officeAgentContactRequests, user } from '../src/schema';
import type { TenantAuthority } from '../src/tenant-authority';
import { runSequentially } from './in-order';
import { quoteIdentifier, TEST_DB_ROLE } from './rls-test-connection';
import { KS_TENANT_ID, type S8RestrictedSession } from './s8-claim-restricted-rls.fixture';

type ContactProof = {
  office: TenantAuthority;
  agent: TenantAuthority;
  staffId: string;
  peerId: string;
  branchId: string;
};

export async function verifyOfficeContactOutcomes(
  t: TestContext,
  { adminDb, fixture }: S8RestrictedSession,
  proof: ContactProof
) {
  const { requestAgentContact, recordAgentContactOutcome, listOfficeAgentContactRequests } =
    await import('../../domain-claims/src/office-agent-contact');
  const { staffId, peerId, branchId } = proof;
  const table = officeAgentContactRequests;
  const tenant = KS_TENANT_ID;
  const caseId = fixture.ks.claimId;
  const saved: (typeof table.$inferSelect)[] = [];
  const request = (createKey: string) => requestAgentContact(proof.office, { caseId, createKey });
  const finish = (requestId: string) =>
    recordAgentContactOutcome(proof.agent, { requestId, outcome: 'contacted', note: 'Synthetic' });
  const readRequest = async (requestId: string) => {
    const [row] = await adminDb.select().from(table).where(eq(table.id, requestId));
    assert.ok(row);
    return row;
  };
  const create = async () => {
    const result = await request(randomUUID());
    assert.ok(result.success, JSON.stringify(result));
    const row = await readRequest(result.requestId);
    saved.push(row);
    return row;
  };
  const readNotices = (row: typeof table.$inferSelect) =>
    adminDb
      .select()
      .from(notifications)
      .where(inArray(notifications.id, [row.agentNoticeId, row.officeNoticeId]));
  const readAudits = (id: string) =>
    adminDb.select().from(auditLog).where(eq(auditLog.entityId, id));

  try {
    await t.test(
      'office outcome goes to the sole fallback manager or is kept without a notice',
      async () => {
        const rows = [await create(), await create(), await create()];
        const [manager, ...extraManagers] = await adminDb
          .select({ id: user.id })
          .from(user)
          .where(
            and(
              eq(user.tenantId, tenant),
              eq(user.branchId, branchId),
              eq(user.role, 'branch_manager')
            )
          );
        assert.ok(manager);
        assert.deepEqual(extraManagers, []);
        const setRole = (id: string, role: string) =>
          adminDb.update(user).set({ role }).where(eq(user.id, id));
        const assign = (id: string) =>
          adminDb.update(claims).set({ staffId: id }).where(eq(claims.id, caseId));
        try {
          await assign(peerId);
          assert.deepEqual(await finish(rows[0].id), { success: true, requestId: rows[0].id });
          const delivered = await readNotices(rows[0]);
          assert.equal(
            delivered.find(row => row.id === rows[0].officeNoticeId)?.userId,
            manager.id
          );

          await setRole(manager.id, 'staff');
          assert.deepEqual(await finish(rows[1].id), { success: true, requestId: rows[1].id });
          await setRole(manager.id, 'branch_manager');
          await setRole(peerId, 'branch_manager');
          assert.deepEqual(await finish(rows[2].id), { success: true, requestId: rows[2].id });

          await runSequentially(rows.slice(1), async row => {
            assert.deepEqual(
              (await readNotices(row)).map(notice => notice.id),
              [row.agentNoticeId]
            );
            const outcomeAudits = (await readAudits(row.id)).filter(
              audit => audit.action === 'office_agent_contact_outcome_recorded'
            );
            assert.equal(outcomeAudits.length, 1);
            assert.deepEqual(outcomeAudits[0].metadata, {
              outcome: 'contacted',
              notificationReason: 'no_eligible_office_recipient',
            });
            assert.equal((await readRequest(row.id)).outcome, 'contacted');
          });
        } finally {
          await setRole(peerId, 'staff');
          await setRole(manager.id, 'branch_manager');
          await assign(staffId);
        }

        const office = await listOfficeAgentContactRequests(proof.office, { caseId });
        assert.ok(office.success);
        for (const row of rows)
          assert.ok(
            office.data.requests.some(item => item.id === row.id && item.status === 'contacted')
          );
      }
    );

    await t.test(
      'audit and inbox failures roll back the request, audit and notice writes',
      async () => {
        const role = quoteIdentifier(TEST_DB_ROLE);
        const rejectInsert = async (
          target: 'audit_log' | 'notifications',
          act: () => Promise<unknown>
        ) => {
          await adminDb.execute(sql.raw(`revoke insert on public.${target} from ${role}`));
          try {
            assert.deepEqual(await act(), { success: false, error: 'failed' });
          } finally {
            await adminDb.execute(sql.raw(`grant insert on public.${target} to ${role}`));
          }
        };
        const createKey = randomUUID();
        const snapshot = async () => ({
          requests: (await adminDb.select().from(table).where(eq(table.createKey, createKey)))
            .length,
          audits: (
            await adminDb
              .select()
              .from(auditLog)
              .where(
                and(
                  eq(auditLog.entityType, 'office_agent_contact_request'),
                  eq(auditLog.actorId, staffId)
                )
              )
          ).length,
          notices: (
            await adminDb
              .select()
              .from(notifications)
              .where(
                and(
                  eq(notifications.tenantId, tenant),
                  eq(notifications.type, 'office_agent_contact_requested')
                )
              )
          ).length,
        });
        const before = await snapshot();
        await rejectInsert('audit_log', () => request(createKey));
        assert.deepEqual(await snapshot(), before);
        await rejectInsert('notifications', () => request(createKey));
        assert.deepEqual(await snapshot(), before);

        const row = await create();
        await rejectInsert('notifications', () => finish(row.id));
        assert.equal((await readRequest(row.id)).outcome, null);
        assert.deepEqual(
          (await readAudits(row.id)).map(audit => audit.action),
          ['office_agent_contact_requested']
        );
        assert.deepEqual(
          (await readNotices(row)).map(notice => notice.id),
          [row.agentNoticeId]
        );

        await adminDb.insert(notifications).values({
          id: row.officeNoticeId,
          tenantId: tenant,
          userId: staffId,
          type: 'system',
          title: 'Synthetic collision control',
          content: 'Synthetic control',
        });
        assert.deepEqual(await finish(row.id), { success: false, error: 'failed' });
        assert.equal((await readRequest(row.id)).outcome, null);
        assert.deepEqual(
          (await readAudits(row.id)).map(audit => audit.action),
          ['office_agent_contact_requested']
        );
        assert.equal(
          (await readNotices(row)).find(notice => notice.id === row.officeNoticeId)?.type,
          'system'
        );
      }
    );
  } finally {
    if (saved.length) {
      await adminDb.delete(notifications).where(
        inArray(
          notifications.id,
          saved.flatMap(row => [row.agentNoticeId, row.officeNoticeId])
        )
      );
      const ids = saved.map(row => row.id);
      await adminDb
        .delete(auditLog)
        .where(
          and(
            eq(auditLog.entityType, 'office_agent_contact_request'),
            inArray(auditLog.entityId, ids)
          )
        );
      await adminDb.delete(table).where(inArray(table.id, ids));
    }
  }
}
