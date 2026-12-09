import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';

import { and, eq, inArray, sql } from 'drizzle-orm';

import {
  agentClients,
  auditLog,
  claims,
  notifications,
  officeAgentContactRequests,
} from '../src/schema';
import type { TenantAuthority } from '../src/tenant-authority';
import { mintTestTenantAuthority } from '../src/testing/tenant-authority';
import { verifyOfficeContactOutcomes } from './office-agent-contact-outcomes.test-support';
import { verifyInboxWithoutContactRls } from './office-agent-contact-readbacks.test-support';
import { quoteIdentifier, TEST_DB_ROLE } from './rls-test-connection';
import { grantRlsTestRole } from './rls-test-grants';
import { KS_TENANT_ID, type S8RestrictedSession } from './s8-claim-restricted-rls.fixture';

type Actors = {
  office: string;
  staff: string;
  peerStaff: string;
  agent: string;
  attribution: string;
};

export async function verifyContactCommands(
  t: TestContext,
  session: S8RestrictedSession,
  principals: { office: TenantAuthority; agent: TenantAuthority },
  actors: Actors
) {
  const { adminDb, fixture } = session;
  const table = officeAgentContactRequests;
  const restricted = quoteIdentifier(TEST_DB_ROLE);
  await grantRlsTestRole(adminDb, [
    'audit_log',
    'notifications',
    'notification_preview_restrictions',
    'user_locale_preferences',
  ]);
  await adminDb.execute(sql.raw(`grant insert on public.audit_log to ${restricted}`));
  await adminDb.execute(
    sql.raw(`grant insert on public.notification_preview_restrictions to ${restricted}`)
  );
  await adminDb.execute(
    sql.raw(`grant insert, update (is_read) on public.notifications to ${restricted}`)
  );
  await adminDb.execute(sql.raw(`grant update (role) on public."user" to ${restricted}`));
  await adminDb.execute(sql.raw(`grant update (is_active) on public.branches to ${restricted}`));
  await adminDb.execute(sql.raw(`grant update (status) on public.agent_clients to ${restricted}`));

  const [
    { requestAgentContact, listOpenAgentContactRequests, recordAgentContactOutcome },
    inbox,
    mark,
  ] = await Promise.all([
    import('../../domain-claims/src/office-agent-contact'),
    import('../../domain-communications/src/notifications/get'),
    import('../../domain-communications/src/notifications/mark-read'),
  ]);
  const create = { caseId: fixture.ks.claimId, createKey: randomUUID() };
  const peer = mintTestTenantAuthority(KS_TENANT_ID, {
    userId: actors.peerStaff,
    role: 'staff',
    purpose: 'session',
    branchId: actors.office,
  });
  const createdIds: string[] = [];
  const notices: string[] = [];

  try {
    await t.test(
      'restricted commands write once, hide revoked inbox notices and replay a terminal result',
      async () => {
        assert.deepEqual(await requestAgentContact(peer, create), {
          success: false,
          error: 'not_found',
        });
        const [
          { withPrincipalTenantContext },
          { resolveOfficeCase, readActiveAttribution, resolveContactActor },
        ] = await Promise.all([
          import('../src/free-start-drafts/context'),
          import('../../domain-claims/src/office-agent-contact/authority'),
        ]);
        const officeActor = resolveContactActor(principals.office, 'office');
        assert.ok(officeActor);
        await withPrincipalTenantContext(principals.office, async tx => {
          const scoped = await resolveOfficeCase(tx, officeActor, create.caseId, 'no key update');
          assert.equal(scoped?.memberId, fixture.ks.userId);
          assert.equal(
            (await readActiveAttribution(tx, KS_TENANT_ID, fixture.ks.userId, true))?.id,
            actors.attribution
          );
        });
        const simultaneous = await Promise.all([
          requestAgentContact(principals.office, create),
          requestAgentContact(principals.office, create),
        ]);
        for (const result of simultaneous) if (result.success) createdIds.push(result.requestId);
        assert.equal(simultaneous[0]?.success, true, JSON.stringify(simultaneous));
        assert.deepEqual(simultaneous[0], simultaneous[1]);
        const requestId = createdIds[0];
        assert.ok(requestId);
        const [saved] = await adminDb.select().from(table).where(eq(table.id, requestId));
        assert.ok(saved);
        notices.push(saved.agentNoticeId, saved.officeNoticeId);
        const agentInbox = { session: { user: { id: actors.agent } }, authority: principals.agent };
        const rows = () => inbox.getNotificationsCore(agentInbox);
        const listed = await listOpenAgentContactRequests(principals.agent, {});
        assert.equal(listed.success, true);
        if (!listed.success) return;
        assert.deepEqual(
          Object.keys(listed.data.requests.find(row => row.id === requestId) ?? {}).sort(
            (left, right) => left.localeCompare(right)
          ),
          ['email', 'id', 'name']
        );
        assert.ok((await rows()).some(item => item.id === saved.agentNoticeId));
        await adminDb
          .update(agentClients)
          .set({ status: 'inactive' })
          .where(eq(agentClients.id, actors.attribution));
        assert.ok(!(await rows()).some(item => item.id === saved.agentNoticeId));
        const refused = await mark.markAsReadCore({
          ...agentInbox,
          notificationId: saved.agentNoticeId,
        });
        assert.equal(refused.success, false);
        await mark.markAllAsReadCore(agentInbox);
        const [hidden] = await adminDb
          .select()
          .from(notifications)
          .where(eq(notifications.id, saved.agentNoticeId));
        assert.equal(hidden?.isRead, false);
        await adminDb
          .update(agentClients)
          .set({ status: 'active' })
          .where(eq(agentClients.id, actors.attribution));
        assert.ok((await rows()).some(item => item.id === saved.agentNoticeId));
        await verifyInboxWithoutContactRls(session, {
          authority: principals.agent,
          actorId: actors.agent,
          linkedNoticeId: saved.agentNoticeId,
        });

        const payload = { requestId, outcome: 'contacted' as const, note: ' Synthetic follow-up ' };
        const writes = await Promise.all([
          recordAgentContactOutcome(principals.agent, payload),
          recordAgentContactOutcome(principals.agent, payload),
        ]);
        assert.deepEqual(writes, [
          { success: true, requestId },
          { success: true, requestId },
        ]);
        assert.deepEqual(
          await recordAgentContactOutcome(principals.agent, { ...payload, outcome: 'not_found' }),
          {
            success: false,
            error: 'not_found',
          }
        );
        const after = await adminDb.select().from(auditLog).where(eq(auditLog.entityId, requestId));
        assert.deepEqual(after.map(row => row.action).sort(), [
          'office_agent_contact_outcome_recorded',
          'office_agent_contact_requested',
        ]);
        const deliveries = await adminDb
          .select()
          .from(notifications)
          .where(inArray(notifications.id, notices));
        assert.equal(deliveries.length, 2);
        assert.equal(deliveries.find(row => row.id === saved.officeNoticeId)?.userId, actors.staff);
        assert.ok(deliveries.every(row => !JSON.stringify(row).includes('Synthetic follow-up')));
        const officeInbox = {
          session: { user: { id: actors.staff } },
          authority: principals.office,
        };
        assert.ok(
          (await inbox.getNotificationsCore(officeInbox)).some(
            row => row.id === saved.officeNoticeId
          )
        );
        await verifyInboxWithoutContactRls(session, {
          authority: principals.office,
          actorId: actors.staff,
          linkedNoticeId: saved.officeNoticeId,
        });
        const assign = (staffId: string) =>
          adminDb.update(claims).set({ staffId }).where(eq(claims.id, create.caseId));
        try {
          await assign(actors.peerStaff);
          assert.ok(
            !(await inbox.getNotificationsCore(officeInbox)).some(
              row => row.id === saved.officeNoticeId
            )
          );
          assert.equal(
            (
              await mark.markAsReadCore({
                ...officeInbox,
                notificationId: saved.officeNoticeId,
              })
            ).success,
            false
          );
          await mark.markAllAsReadCore(officeInbox);
          const [hidden] = await adminDb
            .select()
            .from(notifications)
            .where(eq(notifications.id, saved.officeNoticeId));
          assert.equal(hidden?.isRead, false);
        } finally {
          await assign(actors.staff);
        }
      }
    );
    await verifyOfficeContactOutcomes(t, session, {
      office: principals.office,
      agent: principals.agent,
      staffId: actors.staff,
      peerId: actors.peerStaff,
      branchId: actors.office,
    });
  } finally {
    await adminDb
      .update(agentClients)
      .set({ status: 'active' })
      .where(eq(agentClients.id, actors.attribution));
    if (notices.length)
      await adminDb.delete(notifications).where(inArray(notifications.id, notices));
    if (createdIds.length) {
      await adminDb
        .delete(auditLog)
        .where(
          and(
            eq(auditLog.entityType, 'office_agent_contact_request'),
            inArray(auditLog.entityId, createdIds)
          )
        );
      await adminDb.delete(table).where(inArray(table.id, createdIds));
    }
  }
}
