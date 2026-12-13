import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { eq } from 'drizzle-orm';

import {
  officeAgentContactRequests as requests,
  agentClients,
  branches,
  claims,
  user,
} from '../src/schema';
import { grantTablePrivileges, withCleanup } from './activity-access-rls.support';
import { grantColumnPrivileges } from './column-grants.support';
import { runSequentially } from './in-order';
import { verifyContactCommands } from './office-agent-contact-commands.test-support';
import { verifyContactCreateWitnesses } from './office-agent-contact-create.test-support';
import { verifySubmittedCaseWitness } from './office-agent-contact-readbacks.test-support';
import { grantRlsTestRole } from './rls-test-grants';
import {
  KS_TENANT_ID,
  MK_TENANT_ID,
  openS8RestrictedSession,
} from './s8-claim-restricted-rls.fixture';

export async function proveOfficeContact(t: TestContext) {
  const session = await openS8RestrictedSession(t, {
    DB_MAX_CONNECTIONS: process.env.DB_MAX_CONNECTIONS ?? '1',
  });
  if (!session) return;
  const { adminDb, fixture } = session;
  const office = fixture.newId('contact_office');
  const otherOffice = fixture.newId('contact_other_office');
  const staff = fixture.newId('contact_staff');
  const peerStaff = fixture.newId('contact_peer_staff');
  const manager = fixture.newId('contact_manager');
  const otherManager = fixture.newId('contact_other_manager');
  const agent = fixture.newId('contact_agent');
  const otherAgent = fixture.newId('contact_other_agent');
  const member = fixture.ks.userId;
  const attribution = fixture.newId('contact_attribution');
  const newAttribution = fixture.newId('contact_new_attribution');
  const duplicateAttribution = fixture.newId('contact_duplicate_attribution');
  const now = new Date();
  const input = {
    id: fixture.newId('contact'),
    tenantId: KS_TENANT_ID,
    memberId: member,
    agentId: agent,
    attributionId: attribution,
    officeBranchId: office,
    requestedByUserId: staff,
    createKey: fixture.newId('contact_key'),
    agentNoticeId: fixture.newId('contact_agent_notice'),
    officeNoticeId: fixture.newId('contact_office_notice'),
  };
  const actors = [
    [staff, 'staff', office],
    [peerStaff, 'staff', office],
    [manager, 'branch_manager', office],
    [otherManager, 'branch_manager', otherOffice],
    [agent, 'agent', null],
    [otherAgent, 'agent', null],
  ] as const;

  let revokeInserts: (() => Promise<void>) | undefined;
  let revokeUpdates: (() => Promise<void>) | undefined;
  try {
    await grantRlsTestRole(adminDb, [
      'user',
      'branches',
      'agent_clients',
      'office_agent_contact_requests',
      'audit_log',
      'notifications',
      'notification_preview_restrictions',
      'user_locale_preferences',
    ]);
    revokeInserts = await grantTablePrivileges(adminDb, [
      ['insert', 'office_agent_contact_requests'],
      ['insert', 'audit_log'],
      ['insert', 'notification_preview_restrictions'],
      ['insert', 'notifications'],
    ]);
    revokeUpdates = await grantColumnPrivileges(adminDb, [
      ['update', 'office_agent_contact_requests', ['outcome', 'outcome_note', 'completed_at']],
      ['update', 'notifications', ['is_read']],
      ['update', 'user', ['role']],
      ['update', 'branches', ['is_active']],
      ['update', 'agent_clients', ['status']],
    ]);
    await adminDb
      .insert(branches)
      .values(
        [office, otherOffice].map(id => ({ id, name: id, slug: id, tenantId: KS_TENANT_ID }))
      );
    await adminDb.insert(user).values(
      actors.map(([id, actorRole, branchId]) => ({
        id,
        tenantId: KS_TENANT_ID,
        name: id,
        email: `${id}@example.test`,
        emailVerified: true,
        role: actorRole,
        branchId,
        createdAt: now,
        updatedAt: now,
      }))
    );
    await adminDb
      .update(claims)
      .set({ branchId: office, staffId: staff, caseLifecycleState: 'submitted' })
      .where(eq(claims.id, fixture.ks.claimId));
    await adminDb.insert(agentClients).values({
      id: attribution,
      tenantId: KS_TENANT_ID,
      agentId: agent,
      memberId: member,
    });
    const [{ withPrincipalTenantContext }, { mintTestTenantAuthority }] = await Promise.all([
      import('../src/free-start-drafts/context'),
      import('../src/testing/tenant-authority'),
    ]);
    const scope = (
      userId: string,
      actorRole: string,
      branchId: string | null,
      tenantId = KS_TENANT_ID
    ) =>
      mintTestTenantAuthority(tenantId, { userId, role: actorRole, branchId, purpose: 'session' });
    const own = scope(staff, 'staff', office);
    const recipient = scope(agent, 'agent', null);
    const officeLead = scope(manager, 'branch_manager', office);
    const idsDependOn = (authority: typeof own) =>
      withPrincipalTenantContext(authority, tx =>
        tx.select({ id: requests.id }).from(requests).where(eq(requests.id, input.id))
      );
    const create = (authority: typeof own, data = input) =>
      withPrincipalTenantContext(authority, tx => tx.insert(requests).values(data).returning());
    const complete = (authority: typeof own) =>
      withPrincipalTenantContext(authority, tx =>
        tx
          .update(requests)
          .set({ outcome: 'contacted', outcomeNote: 'Synthetic contact', completedAt: new Date(0) })
          .where(eq(requests.id, input.id))
          .returning({ completedAt: requests.completedAt })
      );

    await t.test('scoped creation refuses other staff, roles, and false attribution', async () => {
      await assert.rejects(
        create(scope(peerStaff, 'staff', office), { ...input, requestedByUserId: peerStaff })
      );
      await assert.rejects(create(scope(staff, 'staff', null)));
      await assert.rejects(create(scope(staff, 'branch_manager', office)));
      await assert.rejects(create(scope(staff, 'staff', office, MK_TENANT_ID)));
      await assert.rejects(create(own, { ...input, agentId: otherAgent }));
      const [row] = await create(own);
      assert.equal(row.id, input.id);
      assert.equal(row.outcome, null);
      assert.deepEqual(await idsDependOn(officeLead), [{ id: input.id }]);
      assert.deepEqual(await idsDependOn(scope(otherManager, 'branch_manager', otherOffice)), []);
      assert.deepEqual(await idsDependOn(scope(peerStaff, 'staff', office)), []);
      assert.deepEqual(await idsDependOn(scope(member, 'member', null)), []);
      assert.deepEqual(await idsDependOn(scope(otherAgent, 'agent', null)), []);
      assert.deepEqual(await idsDependOn(scope(agent, 'agent', null, MK_TENANT_ID)), []);
      const blank = await session.withTenantContext({ tenantId: KS_TENANT_ID }, tx =>
        tx.select({ id: requests.id }).from(requests).where(eq(requests.id, input.id))
      );
      assert.deepEqual(blank, []);
    });

    await t.test('only the same sole live attribution revives its request', async () => {
      assert.deepEqual(await idsDependOn(recipient), [{ id: input.id }]);
      await adminDb.insert(agentClients).values({
        id: duplicateAttribution,
        tenantId: KS_TENANT_ID,
        agentId: otherAgent,
        memberId: member,
      });
      assert.deepEqual(await idsDependOn(recipient), []);
      assert.deepEqual(await complete(recipient), []);
      await adminDb.delete(agentClients).where(eq(agentClients.id, duplicateAttribution));
      await adminDb
        .update(agentClients)
        .set({ status: 'inactive' })
        .where(eq(agentClients.id, attribution));
      await adminDb.insert(agentClients).values({
        id: newAttribution,
        tenantId: KS_TENANT_ID,
        agentId: otherAgent,
        memberId: member,
      });
      assert.deepEqual(await idsDependOn(recipient), []);
      assert.deepEqual(await idsDependOn(scope(otherAgent, 'agent', null)), []);
      await adminDb.delete(agentClients).where(eq(agentClients.id, newAttribution));
      await adminDb
        .update(agentClients)
        .set({ status: 'active' })
        .where(eq(agentClients.id, attribution));
      await adminDb.update(user).set({ role: 'member' }).where(eq(user.id, agent));
      assert.deepEqual(await idsDependOn(recipient), []);
      await adminDb.update(user).set({ role: 'agent' }).where(eq(user.id, agent));
      assert.deepEqual(await idsDependOn(recipient), [{ id: input.id }]);
    });

    await t.test(
      'terminal writes are column-scoped and allowed only once by the exact agent',
      async () => {
        const mutateId = () =>
          withPrincipalTenantContext(recipient, tx =>
            tx.update(requests).set({ agentId: otherAgent }).where(eq(requests.id, input.id))
          );
        await assert.rejects(mutateId);
        await assert.rejects(
          withPrincipalTenantContext(recipient, tx =>
            tx.delete(requests).where(eq(requests.id, input.id))
          )
        );
        assert.deepEqual(await complete(own), []);
        assert.deepEqual(await complete(scope(otherAgent, 'agent', null)), []);
        const [row] = await complete(recipient);
        assert.ok(row?.completedAt && row.completedAt.getTime() > 0);
        assert.deepEqual(await complete(recipient), []);
        const [terminal] = await adminDb.select().from(requests).where(eq(requests.id, input.id));
        assert.equal(terminal.outcome, 'contacted');
        assert.equal(terminal.outcomeNote, 'Synthetic contact');
        await assert.rejects(
          adminDb
            .update(requests)
            .set({ outcomeNote: 'Terminal rewrite' })
            .where(eq(requests.id, input.id))
        );
      }
    );
    await verifyContactCommands(
      t,
      session,
      { office: own, agent: recipient },
      { office, staff, peerStaff, agent, attribution }
    );
    await verifyContactCreateWitnesses(
      t,
      session,
      { office: own, manager: officeLead },
      { office, otherOffice, staff, manager, agent, otherAgent, attribution }
    );
    await t.test(
      'a concurrent reassignment revokes the requested case despite a second eligible case',
      async () => {
        await verifySubmittedCaseWitness(
          session,
          own,
          { id: staff, peerId: peerStaff, branchId: office },
          input.id
        );
      }
    );
  } finally {
    await withCleanup(
      t,
      async () => {
        await adminDb.delete(requests).where(eq(requests.id, input.id));
        await runSequentially([attribution, newAttribution, duplicateAttribution], async id => {
          await adminDb.delete(agentClients).where(eq(agentClients.id, id));
        });
        await adminDb
          .update(claims)
          .set({ branchId: null, staffId: null })
          .where(eq(claims.id, fixture.ks.claimId));
        await runSequentially(actors, async ([id]) => {
          await adminDb.delete(user).where(eq(user.id, id));
        });
        await runSequentially([office, otherOffice], async id => {
          await adminDb.delete(branches).where(eq(branches.id, id));
        });
      },
      () => [async () => revokeUpdates?.(), async () => revokeInserts?.(), () => session.close()]
    );
  }
}
