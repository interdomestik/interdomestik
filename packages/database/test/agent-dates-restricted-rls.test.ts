import assert from 'node:assert/strict';
import test from 'node:test';
import { eq, getTableColumns, inArray } from 'drizzle-orm';

import {
  agentClients,
  branches,
  memberLeads,
  sponsorRosterEntries,
  sponsorTerms,
  subscriptions,
  user,
} from '../src/schema';
import {
  actorIn,
  assertRestrictedPosture,
  grantTablePrivileges,
  ksActor,
  openActivitySession,
  withCleanup,
} from './activity-access-rls.support';
import { assertAgentContactCohorts } from './agent-contact-cohorts.rls-support';
import { grantColumnPrivileges } from './column-grants.support';
import { runSequentially } from './in-order';
import { KS_TENANT_ID, MK_TENANT_ID } from './s8-claim-restricted-rls.fixture';
import { covered, withSponsorStatusFixture } from './wp11-claim-recovery-coverage.fixture';

test('agent date reads use the restricted role and retain the existing visibility', async t => {
  const connection = await openActivitySession(t);
  if (!connection) return;
  const { adminDb, fixture } = connection;
  const id = (key: string) => fixture.newId(`agent_dates_${key}`);
  const branch = id('branch');
  const otherBranch = id('other_branch');
  const foreignBranch = id('foreign_branch');
  const a = ksActor(id('agent'), 'agent', branch);
  const peer = ksActor(id('peer'), 'agent', branch);
  const foreign = actorIn(MK_TENANT_ID, id('foreign'), 'agent', foreignBranch);
  const tenantId = KS_TENANT_ID;
  const ownId = a.session.user.id;
  const peerId = peer.session.user.id;
  const foreignId = foreign.session.user.id;
  const now = new Date();
  const { skopjeDate, skopjeDayStart } =
    await import('../../domain-membership-billing/src/membership-calendar');
  const today = skopjeDate(now);
  const starts = skopjeDayStart(today, -20);
  const cutoff = skopjeDayStart(today, 14);
  const inside = new Date(cutoff.getTime() - 1);
  const inactiveId = id('inactive');
  const memberRows = [
    {
      id: id('eligible'),
      tenantId,
      branchId: branch,
      owner: ownId,
      subBranch: branch,
      end: inside,
    },
    {
      id: id('peer_client'),
      tenantId,
      branchId: branch,
      owner: peerId,
      subBranch: branch,
      end: inside,
    },
    {
      id: id('foreign_client'),
      tenantId: MK_TENANT_ID,
      branchId: foreignBranch,
      owner: foreignId,
      subBranch: foreignBranch,
      end: inside,
    },
    {
      id: id('member_branch'),
      tenantId,
      branchId: otherBranch,
      owner: ownId,
      subBranch: branch,
      end: inside,
    },
    {
      id: id('sub_branch'),
      tenantId,
      branchId: branch,
      owner: ownId,
      subBranch: otherBranch,
      end: inside,
    },
    {
      id: id('missing_member_branch'),
      tenantId,
      branchId: null,
      owner: ownId,
      subBranch: branch,
      end: inside,
    },
    {
      id: id('missing_sub_branch'),
      tenantId,
      branchId: branch,
      owner: ownId,
      subBranch: null,
      end: inside,
    },
    {
      id: id('unknown_end'),
      tenantId,
      branchId: branch,
      owner: ownId,
      subBranch: branch,
      end: null,
    },
    { id: id('cutoff'), tenantId, branchId: branch, owner: ownId, subBranch: branch, end: cutoff },
    { id: id('expired'), tenantId, branchId: branch, owner: ownId, subBranch: branch, end: now },
    { id: inactiveId, tenantId, branchId: branch, owner: ownId, subBranch: branch, end: inside },
    {
      id: id('sponsored'),
      tenantId,
      branchId: branch,
      owner: ownId,
      subBranch: branch,
      end: inside,
    },
  ];
  const [eligible, peerClient, foreignClient] = memberRows;
  const sponsored = memberRows[memberRows.length - 1];
  const actors = [a, peer, foreign].map(({ session }) => session.user);
  const userIds = [...actors.map(actor => actor.id), ...memberRows.map(member => member.id)];
  const leadIds: string[] = [];
  const revokes: Array<() => Promise<unknown>> = [];

  await withCleanup(
    t,
    async () => {
      revokes.push(
        await grantTablePrivileges(adminDb, [
          ['select', 'agent_clients'],
          ['select', 'subscriptions'],
          ['select', 'user'],
          ['select', 'member_leads'],
          ['select', 'branches'],
        ])
      );
      const columns = (table: typeof sponsorTerms | typeof sponsorRosterEntries) =>
        Object.values(getTableColumns(table)).map(column => column.name);
      revokes.push(
        await grantColumnPrivileges(adminDb, [
          ['select', 'sponsor_terms', columns(sponsorTerms)],
          ['select', 'sponsor_roster_entries', columns(sponsorRosterEntries)],
          ['select', 'sponsor_handover_intents', ['id', 'tenant_id', 'paid_until']],
          ['select', 'sponsor_term_revisions', ['id', 'tenant_id', 'term_id']],
          ['select', 'sponsor_revision_decisions', ['id', 'tenant_id', 'revision_id', 'decision']],
        ])
      );
      await adminDb.insert(branches).values(
        [branch, otherBranch, foreignBranch].map(key => ({
          id: key,
          tenantId: key === foreignBranch ? MK_TENANT_ID : tenantId,
          name: key,
          slug: key,
        }))
      );
      await adminDb.insert(user).values(
        [
          ...actors,
          ...memberRows.map(({ id, tenantId, branchId }) => ({
            id,
            tenantId,
            branchId,
            role: 'member',
          })),
        ].map(person => ({
          ...person,
          name: person.id,
          email: `${person.id}@example.test`,
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        }))
      );
      await adminDb.insert(agentClients).values(
        memberRows.map(member => ({
          id: id('link'),
          tenantId: member.tenantId,
          agentId: member.owner,
          memberId: member.id,
          status: member.id === inactiveId ? 'inactive' : 'active',
        }))
      );
      await adminDb.insert(subscriptions).values(
        memberRows
          .filter(member => member !== sponsored)
          .map(member => ({
            id: id('sub'),
            tenantId: member.tenantId,
            branchId: member.subBranch,
            userId: member.id,
            planId: 'standard',
            provider: 'paddle',
            currentPeriodStart: starts,
            currentPeriodEnd: member.end,
          }))
      );

      await assertRestrictedPosture(a.authority, [
        'agent_clients',
        'subscriptions',
        'member_leads',
        'sponsor_roster_entries',
      ]);
      const { getAgentRenewals, getAgentUsersCore } =
        await import('../../domain-users/src/agent/get-users');
      await withSponsorStatusFixture(
        { adminDb, ownerId: sponsored.id, staffId: ownId, newId: id },
        {
          ...covered,
          subscription: { provider: 'paddle', planId: 'family', exhaustAllowance: false },
        },
        async sponsor => {
          await adminDb
            .update(subscriptions)
            .set({ branchId: branch, currentPeriodEnd: inside })
            .where(eq(subscriptions.id, sponsor.subscriptionId));
          const existing = await getAgentUsersCore(a);
          assert.equal(
            existing.find(person => person.id === sponsored.id)?.membershipSource,
            'sponsor'
          );
          const homeCount = (await getAgentRenewals({ ...a, now })).length;
          const list = await getAgentRenewals({ ...a, now });
          assert.equal(homeCount, list.length);
          assert.deepEqual(
            list.map(person => person.id),
            [eligible.id]
          );
          assert.deepEqual(
            (await getAgentRenewals({ ...peer, now })).map(person => person.id),
            [peerClient.id]
          );
          assert.deepEqual(
            (await getAgentRenewals({ ...foreign, now })).map(person => person.id),
            [foreignClient.id]
          );
          const afterMoving = ksActor(ownId, 'agent', otherBranch);
          assert.deepEqual(await getAgentRenewals({ ...afterMoving, now }), []);
          assert.deepEqual(await getAgentRenewals({ ...a, now, search: peerClient.id }), []);
        }
      );

      const member = ksActor(eligible.id, 'member', branch);
      const blank = ksActor(ownId, 'agent', ' ');
      const injected = { authority: a.authority, session: foreign.session };
      await runSequentially([member, blank, injected], actor =>
        assert.rejects(getAgentRenewals({ ...actor, now }), /Unauthorized/)
      );

      await assertAgentContactCohorts({
        adminDb,
        id,
        a,
        peer,
        foreign,
        member,
        blank,
        injected,
        otherBranch,
        now,
        leadIds,
      });
    },
    () => {
      const reversedRevokes = [...revokes];
      reversedRevokes.reverse();
      return [
        async () => {
          // A failure before the first contact leaves this list empty; the cleanup must not hide it.
          if (leadIds.length > 0) {
            await adminDb.delete(memberLeads).where(inArray(memberLeads.id, leadIds));
          }
        },
        () => adminDb.delete(subscriptions).where(inArray(subscriptions.userId, userIds)),
        () => adminDb.delete(agentClients).where(inArray(agentClients.memberId, userIds)),
        () => adminDb.delete(user).where(inArray(user.id, userIds)),
        () =>
          adminDb
            .delete(branches)
            .where(inArray(branches.id, [branch, otherBranch, foreignBranch])),
        ...reversedRevokes,
        () => connection.close(),
      ];
    }
  );
});
