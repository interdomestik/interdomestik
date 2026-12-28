import assert from 'node:assert/strict';

import { memberLeads } from '../src/schema';
import { ksActor } from './activity-access-rls.support';
import { runSequentially } from './in-order';
import type { S8RestrictedSession } from './s8-claim-restricted-rls.fixture';

type Actor = ReturnType<typeof ksActor>;

export async function assertAgentContactCohorts({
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
}: {
  adminDb: S8RestrictedSession['adminDb'];
  id: (key: string) => string;
  a: Actor;
  peer: Actor;
  foreign: Actor;
  member: Actor;
  blank: Actor;
  injected: Actor;
  otherBranch: string;
  now: Date;
  leadIds: string[];
}) {
  const { id: ownId, branchId: branch, tenantId } = a.session.user;
  const { id: foreignId, branchId: foreignBranch } = foreign.session.user;
  assert.ok(branch && foreignBranch);
  const { id: peerId } = peer.session.user;
  const { addMonths, skopjeDate, skopjeDayStart } =
    await import('../../domain-membership-billing/src/membership-calendar');
  const today = skopjeDate(now);
  const [{ agentLeadScope, getAgentLeadsCore }, { getContactCohorts }, { withTenantAuthority }] =
    await Promise.all([
      import('../../../apps/web/src/app/[locale]/(agent)/agent/leads/_core'),
      import('../../../apps/web/src/features/agent/leads/contact-cohorts'),
      import('../src/tenant-authority-context'),
    ]);
  const prior = addMonths(new Date(`${today}T00:00:00Z`), -1)
    .toISOString()
    .slice(0, 10);
  const lead = (key: string, overrides: Partial<typeof memberLeads.$inferInsert> = {}) => {
    const keyId = id(key);
    leadIds.push(keyId);
    return {
      id: keyId,
      tenantId,
      branchId: branch,
      agentId: ownId,
      firstName: 'Lead',
      lastName: key,
      email: `${keyId}@example.test`,
      phone: '+38344000000',
      consentNoticeVersion: 'p1-agent-notice-v1',
      captureChannel: 'agent_assisted' as const,
      consentCapturedAt: now,
      consentCapturedBy: ownId,
      createdAt: skopjeDayStart(today),
      updatedAt: now,
      ...overrides,
    };
  };
  const converted = lead('converted', {
    status: 'converted',
    convertedUserId: member.session.user.id,
  });
  const statusOnly = lead('status_only', { status: 'converted' });
  const pending = lead('pending', { status: 'payment_pending' });
  const closed = lead('closed', { status: 'expired' });
  const previous = lead('previous', { createdAt: skopjeDayStart(prior) });
  const wrongBranch = lead('wrong_branch', { branchId: otherBranch });
  const wrongAgent = lead('wrong_agent', { agentId: peerId, consentCapturedBy: peerId });
  const wrongTenant = lead('wrong_tenant', {
    tenantId: foreign.session.user.tenantId,
    branchId: foreignBranch,
    agentId: foreignId,
    consentCapturedBy: foreignId,
  });
  await adminDb
    .insert(memberLeads)
    .values([
      converted,
      statusOnly,
      pending,
      closed,
      previous,
      wrongBranch,
      wrongAgent,
      wrongTenant,
    ]);
  const readContacts = async (actor: typeof a) => {
    const scope = agentLeadScope(actor);
    const leads = await withTenantAuthority(actor.authority, db =>
      getAgentLeadsCore(scope, { db })
    );
    return getContactCohorts(leads, now).lists;
  };
  const {
    current,
    currentMembers,
    waiting,
    closed: closedRows,
    previous: previousRows,
  } = await readContacts(a);
  const compareIds = (left: string, right: string) => {
    if (left === right) return 0;
    return left < right ? -1 : 1;
  };
  assert.deepEqual(
    current.map(item => item.id).sort(compareIds),
    [converted.id, statusOnly.id, pending.id, closed.id].sort(compareIds)
  );
  assert.deepEqual(
    currentMembers.map(item => item.id),
    [converted.id]
  );
  assert.deepEqual(
    waiting.map(item => item.id),
    [pending.id]
  );
  assert.deepEqual(
    closedRows.map(item => item.id),
    [closed.id]
  );
  assert.deepEqual(
    previousRows.map(item => item.id),
    [previous.id]
  );
  assert.deepEqual(
    (await readContacts(peer)).current.map(item => item.id),
    [wrongAgent.id]
  );
  assert.deepEqual(
    (await readContacts(foreign)).current.map(item => item.id),
    [wrongTenant.id]
  );
  assert.deepEqual(
    (await readContacts(ksActor(ownId, 'agent', otherBranch))).current.map(item => item.id),
    [wrongBranch.id]
  );
  await runSequentially([member, blank, injected], actor =>
    assert.rejects(readContacts(actor), /matching session authority/)
  );
}
