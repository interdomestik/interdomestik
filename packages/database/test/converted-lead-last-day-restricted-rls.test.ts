import assert from 'node:assert/strict';
import test from 'node:test';

import { inArray } from 'drizzle-orm';

import { branches, memberLeads, subscriptions, user } from '../src/schema';
import {
  actorIn,
  assertRestrictedPosture,
  type Cleanups,
  grantTablePrivileges,
  ksActor,
  openActivitySession,
  withCleanup,
} from './activity-access-rls.support';
import { KS_TENANT_ID, MK_TENANT_ID } from './s8-claim-restricted-rls.fixture';

// R-06: a repeated cash approval reads the last covered day of the membership its lead became. The
// domain query runs on a real database as the restricted role: the own tenant's converted lead has
// its day, another tenant's lead and a lead that was never converted have none.
test('the restricted role reads the last covered day only of a converted lead of its tenant', async t => {
  const session = await openActivitySession(t);
  if (!session) return;
  const { adminDb, fixture } = session;
  const own = (tenantId: string, name: string, end: string) => ({
    tenantId,
    end: new Date(end),
    branch: fixture.newId(`cld_branch_${name}`),
    agent: fixture.newId(`cld_agent_${name}`),
    member: fixture.newId(`cld_member_${name}`),
    converted: fixture.newId(`cld_converted_${name}`),
    open: fixture.newId(`cld_open_${name}`),
  });
  // One end at Skopje midnight, one older end at a clock time: both name the day before.
  const ks = own(KS_TENANT_ID, 'ks', '2028-08-31T22:00:00Z');
  const mk = own(MK_TENANT_ID, 'mk', '2029-01-15T09:00:00Z');
  const tenants = [ks, mk];
  const leadIds = tenants.flatMap(item => [item.converted, item.open]);
  const userIds = tenants.flatMap(item => [item.agent, item.member]);
  let revoke: (() => Promise<void>) | null = null;
  // Registered before the first write, so a failure part-way through seeding still cleans up.
  const cleanups: Cleanups = [
    () => adminDb.delete(memberLeads).where(inArray(memberLeads.id, leadIds)),
    () => adminDb.delete(subscriptions).where(inArray(subscriptions.userId, userIds)),
    () => adminDb.delete(user).where(inArray(user.id, userIds)),
    () =>
      adminDb.delete(branches).where(
        inArray(
          branches.id,
          tenants.map(item => item.branch)
        )
      ),
    async () => revoke?.(),
    () => session.close(),
  ];

  await withCleanup(
    t,
    async () => {
      revoke = await grantTablePrivileges(adminDb, [
        ['select', 'member_leads'],
        ['select', 'subscriptions'],
      ]);
      const now = new Date();
      await adminDb.insert(branches).values(
        tenants.map(({ branch, tenantId }) => ({
          id: branch,
          tenantId,
          name: branch,
          slug: branch,
        }))
      );
      await adminDb.insert(user).values(
        tenants.flatMap(({ tenantId, branch, agent, member }) =>
          [
            [agent, 'agent'],
            [member, 'member'],
          ].map(([id, role]) => ({
            id,
            tenantId,
            branchId: branch,
            role,
            name: id,
            email: `${id}@example.test`,
            emailVerified: true,
            createdAt: now,
            updatedAt: now,
          }))
        )
      );
      await adminDb.insert(subscriptions).values(
        tenants.map(({ tenantId, branch, member, end }) => ({
          id: `sub-${member}`,
          tenantId,
          branchId: branch,
          userId: member,
          planId: 'standard',
          status: 'active' as const,
          provider: 'cash',
          currentPeriodStart: now,
          currentPeriodEnd: end,
        }))
      );
      await adminDb.insert(memberLeads).values(
        tenants.flatMap(({ tenantId, branch, agent, member, converted, open }) =>
          [
            { id: converted, status: 'converted' as const, convertedUserId: member },
            { id: open, status: 'paid' as const, convertedUserId: null },
          ].map(lead => ({
            ...lead,
            tenantId,
            branchId: branch,
            agentId: agent,
            firstName: 'Lead',
            lastName: lead.id,
            email: `${lead.id}@example.test`.toLowerCase(),
            phone: '+38344000000',
            consentNoticeVersion: 'lead-notice-v1',
            captureChannel: 'agent_assisted' as const,
            consentCapturedAt: now,
            consentCapturedBy: agent,
            createdAt: now,
            updatedAt: now,
          }))
        )
      );

      const { authority } = ksActor('cld-admin', 'tenant_admin');
      await assertRestrictedPosture(authority, ['member_leads', 'subscriptions']);
      const { readConvertedLastCoveredDay } =
        await import('../../domain-leads/src/converted-last-day');

      // The repeated approval of the own tenant's lead.
      assert.equal(
        await readConvertedLastCoveredDay(authority, { leadId: ks.converted }),
        '2028-08-31'
      );
      // The other tenant's lead has a day under its own authority: its absence is the tenant rule.
      const other = actorIn(MK_TENANT_ID, 'cld-admin-mk', 'tenant_admin').authority;
      assert.equal(
        await readConvertedLastCoveredDay(other, { leadId: mk.converted }),
        '2029-01-14'
      );
      assert.equal(await readConvertedLastCoveredDay(authority, { leadId: mk.converted }), null);
      assert.equal(await readConvertedLastCoveredDay(other, { leadId: ks.converted }), null);
      // A paid lead that was never converted, and a lead that does not exist.
      assert.equal(await readConvertedLastCoveredDay(authority, { leadId: ks.open }), null);
      assert.equal(await readConvertedLastCoveredDay(authority, { leadId: 'cld-missing' }), null);
    },
    () => cleanups
  );
});
