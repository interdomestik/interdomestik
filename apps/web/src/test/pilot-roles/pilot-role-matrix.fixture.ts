export type CaseKey = 'submitted' | 'draft' | 'neighbour' | 'foreign';
export type Actor = Readonly<{
  id: string;
  tenantId: string;
  role: 'member' | 'agent' | 'staff' | 'branch_manager' | 'tenant_admin';
  branchId: string | null;
}>;

/** Text that only the employee's case carries: a company view must never contain any of it. */
export const CASE_MARKER = 'WP16-EMPLOYEE-CASE-CONTENT';

/**
 * The employee's submitted case and draft share one assignee, isolating the draft rule.
 * The company contact, other branch office, and foreign tenant can each read their own case.
 */
export function describePilotRoles(prefix: string, market: 'ks' | 'mk') {
  const id = (name: string) => `${prefix}-${market}-${name}`;
  const home = `tenant_${market}-${prefix}-home`;
  const foreign = `tenant_ks-${prefix}-${market}-foreign`;
  const homeMarket =
    market === 'mk'
      ? { countryCode: 'MK', currency: 'MKD' }
      : { countryCode: 'XK', currency: 'EUR' };
  const branch = {
    own: id('branch-own'),
    other: id('branch-other'),
    foreign: id('branch-foreign'),
  };
  const actor = (
    name: string,
    role: Actor['role'],
    branchId: string | null = null,
    tenantId = home
  ): Actor => ({ id: id(name), tenantId, role, branchId });
  const actors = {
    employee: actor('employee', 'member'),
    companyContact: actor('company-contact', 'member'),
    agent: actor('agent', 'agent', branch.own),
    staff: actor('staff', 'staff', branch.own),
    staffOtherBranch: actor('staff-other', 'staff', branch.other),
    branchManager: actor('manager', 'branch_manager', branch.own),
    branchManagerOther: actor('manager-other', 'branch_manager', branch.other),
    admin: actor('admin', 'tenant_admin'),
    foreignMember: actor('foreign-member', 'member', null, foreign),
    foreignAgent: actor('foreign-agent', 'agent', branch.foreign, foreign),
    foreignStaff: actor('foreign-staff', 'staff', branch.foreign, foreign),
    foreignManager: actor('foreign-manager', 'branch_manager', branch.foreign, foreign),
    foreignAdmin: actor('foreign-admin', 'tenant_admin', null, foreign),
  } as const;
  const caseIds = (key: CaseKey) => ({
    claimId: id(`case-${key}`),
    legacyDocument: id(`document-${key}`),
    sharedDocument: id(`shared-document-${key}`),
    publicMessage: id(`message-${key}`),
    internalMessage: id(`internal-${key}`),
  });
  return {
    home,
    foreign,
    homeMarket,
    tenants: [
      { id: home, name: home, legalName: home, ...homeMarket },
      { id: foreign, name: foreign, legalName: foreign, countryCode: 'XK', currency: 'EUR' },
    ],
    branch,
    actors,
    cases: {
      submitted: caseIds('submitted'),
      draft: caseIds('draft'),
      neighbour: caseIds('neighbour'),
      foreign: caseIds('foreign'),
    },
    sponsor: {
      leadId: id('lead'),
      entityId: id('entity'),
      planId: id('plan'),
      sponsorId: id('sponsor'),
      termId: id('term'),
      entryId: id('entry'),
    },
    subscriptionId: id('subscription'),
    usageId: id('usage'),
  };
}
export type PilotRoles = ReturnType<typeof describePilotRoles>;
