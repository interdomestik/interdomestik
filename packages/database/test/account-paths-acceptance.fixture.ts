import { randomUUID } from 'node:crypto';

import { proveK1Roster } from './k1-role-writer-approvals.fixture';
import { ids, withK1Login } from './k1-role-writer.fixture';
import { importApplicationExport } from './legal-acceptance-application.test-support';
import {
  advanceTo,
  approveIdentityClass,
  attestOperators,
  issueScope,
  office,
  officeCast,
  seedOffice,
  withOfficeLogin,
} from './office-registration.fixture';
import type { ScratchClient } from './pg/scratch-database';
import { insert, row, seedSponsorScope } from './sponsor-test-fixture';

/** An account as one creation path left it: which path, which tenant, which person. */
export type CreatedAccount = Readonly<{ path: string; tenant: string; email: string }>;

const roster = { path: 'imported member', email: 'k1-test-member-first@example.invalid' };
const sellingTenant = ids.other;
const sellingBranch = ids.foreignBranch;
const agent = 'paths-test-agent';

const openSales = (admin: ScratchClient, tenant: string) =>
  admin`insert into tenant_settings (id, tenant_id, category, key, value)
    values (${randomUUID()}, ${tenant}, 'pilot', 'new_sales', '{"enabled":true,"revision":1}')`;

/** The two pilot paths run through their database commands, each under its own restricted login. */
export async function createPilotAccounts(
  admin: ScratchClient,
  url: URL
): Promise<CreatedAccount[]> {
  const cast = officeCast(await seedOffice(admin));
  await approveIdentityClass(admin);
  await withOfficeLogin(admin, url, 'scope_issuer', issuer =>
    withOfficeLogin(admin, url, 'call', async call => {
      await attestOperators(issuer);
      const { registration } = await issueScope(admin, issuer);
      await advanceTo(admin, call, cast, registration, 'registered');
    })
  );
  await withK1Login(admin, url, 'approval', approver =>
    withK1Login(admin, url, 'roster_call', caller => proveK1Roster(admin, approver, caller))
  );
  return [
    { path: 'office registration', tenant: ids.pilot, email: office.email },
    { ...roster, tenant: ids.pilot },
  ];
}

export async function seedSellingTenant(admin: ScratchClient) {
  await openSales(admin, sellingTenant);
  await admin`insert into "user" (id, tenant_id, branch_id, role, name, email, "emailVerified", "createdAt", "updatedAt")
    values (${agent}, ${sellingTenant}, ${sellingBranch}, 'agent', 'Synthetic', ${agent + '@example.invalid'}, true, now(), now())`;
  await admin.unsafe(`grant select, insert, update, delete on "user", member_leads, lead_payment_attempts,
    subscriptions, membership_cards, membership_plans, agent_clients, tenant_settings, tenants,
    branches, audit_log to interdomestik_runtime_rls`);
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

  const sale = { path: 'agent sale', tenant: sellingTenant, email: 'paths-sale@example.invalid' };
  const lead = 'paths-lead-agent';
  await admin`insert into member_leads (id, tenant_id, branch_id, agent_id, first_name, last_name,
      email, phone, status, consent_notice_version, consent_captured_at, capture_channel, updated_at)
    values (${lead}, ${sellingTenant}, ${sellingBranch}, ${agent}, 'Synthetic', 'Sale', ${sale.email},
      '+38970000002', 'paid', 'v1', now(), 'public_form', now())`;
  await admin`insert into lead_payment_attempts (id, tenant_id, lead_id, method, status, amount,
      verified_by, verified_at, updated_at)
    values (${lead + '-cash'}, ${sellingTenant}, ${lead}, 'cash', 'succeeded', 1,
      ${ids.operator}, now(), now())`;
  const converted = await convertLeadToMember(authority, {
    leadId: lead,
    admission: { kind: 'verified_cash', attemptId: `${lead}-cash` },
  });
  if (!converted) throw new Error('Expected the paid lead to become a member');
  return [list, sale];
}
