import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mintTestTenantAuthority } from '../../src/testing/tenant-authority';
import { paymentPortTestScheduledAuthority } from '../exchange-rates.fixture';
import { END, MID, START, type Scope, uid } from '../sponsor-seed.test-support';
import type { ScratchClient } from './scratch-database';

function result<T>(value: { ok: true; value: T } | { ok: false; error: string }): T {
  assert.ok(value.ok, 'error' in value ? value.error : undefined);
  return value.value;
}

export async function proveSponsorJourneys(owner: ScratchClient, a: Scope) {
  await owner`insert into tenant_settings (id, tenant_id, category, key, value)
    values (${uid()}, ${a.tenant}, 'pilot', 'new_sales', '{"enabled":true,"revision":1}'::jsonb)`;
  await owner`update public."user" set role = 'member' where id = ${a.user}`;
  await owner`update subscriptions set provider_subscription_id = ${a.subscription}
    where id = ${a.subscription}`;

  // The production modules load after the opt-out fixture installs the two guarded clients.
  const { withTenantAuthority } = await import('../../src/tenant-authority-context');
  const { createSponsor, createTerm, addRevision } =
    await import('../../../domain-membership-billing/src/sponsors/terms');
  const { decideRevision, terminateTerm } =
    await import('../../../domain-membership-billing/src/sponsors/decisions');
  const { uploadRoster } =
    await import('../../../domain-membership-billing/src/sponsors/roster-upload');
  const { provisionEntry } =
    await import('../../../domain-membership-billing/src/sponsors/provisioning');
  const { recordHandoverEvidence } =
    await import('../../../domain-membership-billing/src/sponsors/handover-staff');
  const { acknowledgeHandoverCharge } =
    await import('../../../domain-membership-billing/src/sponsors/staff-tasks');
  const { claimDueMail, finishMail, markDispatching, scheduledMailAuthority } =
    await import('../../../domain-membership-billing/src/sponsors/mail-outbox');
  const { readPersonCoverage } =
    await import('../../../domain-membership-billing/src/sponsor-coverage/resolve');

  const agent = { userId: a.user, role: 'agent', branchId: a.branch, agentTier: 'office' };
  const staff = { userId: a.staff, role: 'staff', branchId: a.branch, agentTier: null };
  const authority = (actor: typeof agent | typeof staff) =>
    mintTestTenantAuthority(a.tenant, { ...actor, purpose: 'session' });
  const agentAuthority = authority(agent);
  const staffAuthority = authority(staff);
  const revision = {
    seatCount: 4,
    pricePerSeatMinor: 100,
    currency: 'EUR',
    contractReference: 'Synthetic contract',
    termsVersion: 'test-v1',
  };
  const { sponsorId } = result(
    await createSponsor(agentAuthority, agent, {
      leadId: a.spareLead,
      legalName: 'Synthetic journey company',
      registrationNumber: null,
      taxNumber: null,
      billingContactName: 'Test',
      billingContactEmail: 'sponsor@example.test',
    })
  );
  const { termId, revisionId: initialRevision } = result(
    await createTerm(agentAuthority, agent, {
      sponsorId,
      termStart: new Date(START),
      termEnd: new Date(END),
      legalEntityId: a.entity,
      planKey: a.plan,
      revision,
    })
  );
  result(
    await decideRevision(staffAuthority, staff, {
      revisionId: initialRevision,
      decision: 'approved',
      invoiceReference: 'synthetic-initial',
    })
  );
  const { revisionId } = result(await addRevision(agentAuthority, agent, { termId, revision }));
  result(
    await decideRevision(staffAuthority, staff, {
      revisionId,
      decision: 'approved',
      invoiceReference: 'synthetic',
    })
  );
  assert.equal(
    result(
      await uploadRoster(agentAuthority, agent, {
        termId,
        secret: randomBytes(32).toString('hex'),
        rows: [{ firstName: 'Test', lastName: 'Member', email: 'seat@example.test' }],
      })
    ).inserted,
    1
  );
  result(
    await terminateTerm(staffAuthority, staff, {
      termId,
      now: new Date(START),
      effectiveAt: new Date(MID),
    })
  );

  // Dunning joins the full subscriptions row to sponsor coverage. Both paths use the same
  // restricted transaction and must distinguish the two existing synthetic users.
  await withTenantAuthority(staffAuthority, async tx => {
    const covered = await readPersonCoverage(tx, a.tenant, a.user);
    assert.equal(covered?.subscription?.id, a.subscription);
    assert.ok(covered.entries.some(entry => entry.id === a.sponsor_roster_entries));
    const without = await readPersonCoverage(tx, a.tenant, a.staff);
    assert.deepEqual(without, { subscription: null, entries: [] });
  });

  const now = new Date(MID);
  const provisioned = await provisionEntry(staffAuthority, {
    entryId: a.sponsor_roster_entries,
    now,
    hasCredential: () => Promise.resolve(true),
  });
  assert.equal(provisioned.outcome, 'awaiting_paid_end');
  result(
    await recordHandoverEvidence(
      staffAuthority,
      staff,
      {
        hasCredential: () => Promise.resolve(true),
      },
      {
        intentId: a.sponsor_handover_intents,
        now,
        paidUntil: new Date('2040-08-01T00:00:00Z'),
        evidenceId: 'wp16-synthetic',
      }
    )
  );
  assert.deepEqual(
    result(
      await acknowledgeHandoverCharge(staffAuthority, staff, {
        chargeId: a.sponsor_handover_charges,
        now,
      })
    ),
    { acknowledged: true }
  );
  await assert.rejects(claimDueMail(staffAuthority, 20), {
    message: 'Sponsor mail requires scheduled home-tenant authority',
  });
  const mailAuthority = paymentPortTestScheduledAuthority(a.tenant);
  const { tenantId } = scheduledMailAuthority(mailAuthority);
  const claimed = await claimDueMail(mailAuthority, 20);
  const lease = claimed.find(candidate => candidate.id === a.sponsor_mail_outbox);
  assert.ok(lease, 'Expected a lease for the seeded sponsor notice');
  // Commit the dispatch marker in its own tenant transaction before recording the outcome.
  assert.equal(
    await withTenantAuthority(mailAuthority, tx => markDispatching(tx, tenantId, lease)),
    true
  );
  assert.equal(await finishMail(mailAuthority, lease, 'dispatching', { state: 'sent' }), 'sent');
}
