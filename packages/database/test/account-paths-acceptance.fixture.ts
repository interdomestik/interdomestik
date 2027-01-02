import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { insertLinkedCashAttempt } from './linked-cash-sale.fixture';
import { ids } from './k1-role-writer.fixture';
import { importApplicationExport } from './legal-acceptance-application.test-support';
import type { ScratchClient } from './pg/scratch-database';
import type { CreatedAccount } from './pilot-accounts.fixture';
import { insert, row, seedSponsorScope } from './sponsor-test-fixture';

const sellingTenant = ids.other;
const sellingBranch = ids.foreignBranch;
const agent = 'paths-test-agent';

const openSales = (admin: ScratchClient, tenant: string) =>
  admin`insert into tenant_settings (id, tenant_id, category, key, value)
    values (${randomUUID()}, ${tenant}, 'pilot', 'new_sales', '{"enabled":true,"revision":1}')`;

const agentSale = {
  path: 'agent sale',
  tenant: sellingTenant,
  email: 'paths-sale@example.invalid',
};
const saleLead = 'paths-lead-agent';
const saleAttempt = `${saleLead}-cash`;
const unlinkedLead = 'paths-lead-unlinked';
const unlinkedAttempt = `${unlinkedLead}-cash`;

export async function seedSellingTenant(admin: ScratchClient) {
  await openSales(admin, sellingTenant);
  await admin`insert into "user" (id, tenant_id, branch_id, role, name, email, "emailVerified", "createdAt", "updatedAt")
    values (${agent}, ${sellingTenant}, ${sellingBranch}, 'agent', 'Synthetic', ${agent + '@example.invalid'}, true, now(), now())`;
  await admin.unsafe(`grant select, insert, update, delete on "user", member_leads, lead_payment_attempts,
    subscriptions, membership_cards, membership_plans, agent_clients, tenant_settings, tenants,
    branches, audit_log to interdomestik_runtime_rls`);
  // The conversion locks the sale of the payment.
  await admin`grant select, update (id) on membership_sales to interdomestik_runtime_rls`;
  await admin`insert into membership_plans (id, tenant_id, name, tier, price, updated_at)
    values ('paths-plan-basic', ${sellingTenant}, 'Synthetic', 'basic', 10, now())`;
  await admin`insert into member_leads (id, tenant_id, branch_id, agent_id, first_name, last_name,
      email, phone, status, consent_notice_version, consent_captured_at, capture_channel, updated_at)
    values (${saleLead}, ${sellingTenant}, ${sellingBranch}, ${agent}, 'Synthetic', 'Sale', ${agentSale.email},
      '+38970000002', 'paid', 'v1', now(), 'public_form', now()),
      (${unlinkedLead}, ${sellingTenant}, ${sellingBranch}, ${agent}, 'Synthetic', 'Unlinked',
      'paths-unlinked@example.invalid', '+38970000003', 'paid', 'v1', now(), 'public_form', now())`;
  // The shared fixture names this tenant's country KS; a cash sale needs the law of a real market.
  await admin`update tenants set country_code = 'XK' where id = ${sellingTenant}`;
  await insertLinkedCashAttempt(admin, {
    attemptId: saleAttempt,
    leadId: saleLead,
    status: 'succeeded',
    verifiedBy: ids.operator,
  });
  await admin`insert into lead_payment_attempts (id, tenant_id, lead_id, method, status, amount,
      verified_by, verified_at, updated_at)
    values (${unlinkedAttempt}, ${sellingTenant}, ${unlinkedLead}, 'cash', 'succeeded', 1,
      ${ids.operator}, now(), now())`;
}

/** Company roster: the provisioning command binds an entry whose address has no account yet. */
export async function createCompanyRosterAccount(admin: ScratchClient): Promise<CreatedAccount> {
  const scope = await seedSponsorScope(admin);
  await openSales(admin, scope.tenant);
  const entry = row(scope, 'sponsor_roster_entries', true);
  await insert(admin, 'sponsor_roster_entries', entry);
  await admin.unsafe(`grant select, update on sponsor_roster_entries, sponsor_terms
    to interdomestik_runtime_rls`);
  const { bindEntryIdentity } =
    await import('../../domain-membership-billing/src/sponsors/provisioning-identity');
  const { mintTestTenantAuthority } = await import('../src/testing/tenant-authority');
  const { withTenantAuthority } = await import('../src/tenant-authority-context');
  const email = String(entry.email_normalized);
  const bound = await withTenantAuthority(mintTestTenantAuthority(scope.tenant), tx =>
    bindEntryIdentity(tx, {
      tenantId: scope.tenant,
      entry: {
        id: String(entry.id),
        termId: scope.sponsor_terms,
        emailHmac: String(entry.email_hmac),
        emailNormalized: email,
        firstName: 'Synthetic',
        lastName: 'Employee',
      },
      branchId: scope.branch,
      mayCreate: true,
      now: new Date(),
    })
  );
  if (bound.kind !== 'bound' || !bound.created) throw new Error('Expected a new roster account');
  return { path: 'company roster', tenant: scope.tenant, email };
}

/** The agent's group list, and a lead that a staff member turns into a member after cash. */
export async function createSoldAccounts(admin: ScratchClient): Promise<CreatedAccount[]> {
  const { mintTestTenantAuthority } = await import('../src/testing/tenant-authority');
  const { registerMemberCore } =
    await import('../../../apps/web/src/lib/actions/agent/register-member.core');
  const { convertLeadToMember } = await importApplicationExport(
    '@interdomestik/domain-leads/convert'
  );
  const authority = mintTestTenantAuthority(sellingTenant, { userId: agent, role: 'agent' });

  const list = { path: 'agent list', tenant: sellingTenant, email: 'paths-list@example.invalid' };
  const form = new FormData();
  form.set('fullName', 'Synthetic List Member');
  form.set('email', list.email);
  form.set('phone', '+38970000001');
  form.set('planId', 'standard');
  const registered = await registerMemberCore({ id: agent }, authority, sellingBranch, form, {
    membershipMode: 'sponsored',
  });
  if (!registered.ok) throw new Error('Expected the agent list row to register');

  const [historical] = await admin<{ sale_id: string | null }[]>`
    select sale_id from lead_payment_attempts
    where tenant_id = ${sellingTenant} and lead_id = ${unlinkedLead} and id = ${unlinkedAttempt}`;
  if (historical?.sale_id !== null) throw new Error('Expected an unlinked historical attempt');
  const operator = mintTestTenantAuthority(sellingTenant, {
    purpose: 'session',
    userId: ids.operator,
    role: 'super_admin',
  });
  await assert.rejects(
    convertLeadToMember(operator, {
      leadId: unlinkedLead,
      admission: { kind: 'verified_cash', attemptId: unlinkedAttempt },
    }),
    /Lead payment is not verified/u
  );
  const converted = await convertLeadToMember(operator, {
    leadId: saleLead,
    admission: { kind: 'verified_cash', attemptId: saleAttempt },
  });
  if (!converted) throw new Error('Expected the paid lead to become a member');
  return [list, agentSale];
}
