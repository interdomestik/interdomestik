import type * as Database from '@interdomestik/database';
import { eq, inArray } from 'drizzle-orm';

type Owner = typeof Database.dbAdmin;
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
 * One company with its billing contact and one employee. The employee owns a submitted case and a
 * draft; both are assigned to the same staff member, so only the draft rule separates them. The
 * company's contact, with the office of the other branch, and the foreign tenant each have a case of
 * their own: they read that one, so their refusal elsewhere is not an actor that reads nothing at all.
 */
export function describePilotRoles(prefix: string) {
  const home = `${prefix}-home`;
  const foreign = `${prefix}-foreign`;
  const id = (name: string) => `${prefix}-${name}`;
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

const emailOf = (actor: Actor) => `${actor.id}@example.test`;
const DAY = 86_400_000;

async function seedPeople(owner: Owner, db: typeof Database, f: PilotRoles, now: Date) {
  await owner
    .insert(db.tenants)
    .values([f.home, f.foreign].map(id => ({ id, name: id, legalName: id, countryCode: 'XK' })));
  await owner.insert(db.branches).values([
    { id: f.branch.own, tenantId: f.home, name: 'Own', slug: f.branch.own },
    { id: f.branch.other, tenantId: f.home, name: 'Other', slug: f.branch.other },
    { id: f.branch.foreign, tenantId: f.foreign, name: 'Foreign', slug: f.branch.foreign },
  ]);
  await owner.insert(db.user).values(
    Object.values(f.actors).map(actor => ({
      ...actor,
      name: actor.id,
      email: emailOf(actor),
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    }))
  );
}

/** The company, its contact's address and the employee's seat on its list. */
async function seedCompany(owner: Owner, db: typeof Database, f: PilotRoles, now: Date) {
  const tenantId = f.home;
  const { agent, companyContact, employee } = f.actors;
  const { leadId, entityId, planId, sponsorId, termId, entryId } = f.sponsor;
  await owner.insert(db.memberLeads).values({
    id: leadId,
    tenantId,
    branchId: f.branch.own,
    agentId: agent.id,
    firstName: 'Test',
    lastName: 'Contact',
    email: emailOf(companyContact),
    phone: '000000000',
    leadKind: 'company',
    companyName: 'Test company',
    consentNoticeVersion: 'p1-agent-notice-v1',
    consentCapturedAt: now,
    consentCapturedBy: agent.id,
    captureChannel: 'agent_assisted',
    updatedAt: now,
  });
  await owner
    .insert(db.legalEntities)
    .values({ id: entityId, tenantId, legalName: entityId, countryCode: 'XK' });
  await owner.insert(db.membershipPlans).values({
    id: planId,
    tenantId,
    name: 'Test plan',
    tier: 'standard',
    price: '20.00',
    updatedAt: now,
  });
  await owner.insert(db.sponsors).values({
    id: sponsorId,
    tenantId,
    branchId: f.branch.own,
    sourceLeadId: leadId,
    legalName: 'Test company',
    billingContactName: 'Test Contact',
    billingContactEmail: emailOf(companyContact),
    createdBy: agent.id,
  });
  await owner.insert(db.sponsorTerms).values({
    id: termId,
    tenantId,
    sponsorId,
    termStart: new Date(now.getTime() - 30 * DAY).toISOString(),
    termEnd: new Date(now.getTime() + 330 * DAY).toISOString(),
    legalEntityId: entityId,
    planKey: planId,
    planId: 'standard',
    createdBy: agent.id,
  });
  await owner.insert(db.sponsorRosterEntries).values({
    id: entryId,
    tenantId,
    termId,
    firstName: 'Test',
    lastName: 'Employee',
    emailNormalized: emailOf(employee),
    emailHmac: entryId,
    userId: employee.id,
    addedBy: agent.id,
  });
}

async function seedCases(owner: Owner, db: typeof Database, f: PilotRoles, now: Date) {
  const { agent, companyContact, employee, staff, staffOtherBranch } = f.actors;
  const { foreignAgent, foreignMember, foreignStaff } = f.actors;
  await owner.insert(db.subscriptions).values({
    id: f.subscriptionId,
    tenantId: f.home,
    userId: employee.id,
    planId: 'standard',
    planKey: f.sponsor.planId,
    provider: 'manual',
    currentPeriodStart: new Date(now.getTime() - 30 * DAY),
    currentPeriodEnd: new Date(now.getTime() + 330 * DAY),
  });
  const home = { member: employee, staff, agent };
  const peopleOf = {
    submitted: home,
    draft: home,
    neighbour: { member: companyContact, staff: staffOtherBranch, agent },
    foreign: { member: foreignMember, staff: foreignStaff, agent: foreignAgent },
  };
  const cases = (['submitted', 'draft', 'neighbour', 'foreign'] as const).map(key => {
    const people = peopleOf[key];
    return { key, people, tenantId: people.staff.tenantId, ...f.cases[key] };
  });
  await owner.insert(db.claims).values(
    cases.map(({ key, people, tenantId, claimId }) => ({
      id: claimId,
      tenantId,
      userId: people.member.id,
      staffId: people.staff.id,
      agentId: people.agent.id,
      branchId: people.staff.branchId,
      title: `${CASE_MARKER} title ${key}`,
      description: `${CASE_MARKER} description ${key}`,
      category: 'property',
      companyName: CASE_MARKER,
      caseLifecycleState: key === 'draft' ? ('draft' as const) : ('submitted' as const),
    }))
  );
  await owner.insert(db.claimDocuments).values(
    cases.map(({ people, tenantId, claimId, legacyDocument }) => ({
      id: legacyDocument,
      tenantId,
      claimId,
      name: `${CASE_MARKER}.pdf`,
      filePath: `synthetic/${legacyDocument}.pdf`,
      fileType: 'application/pdf',
      fileSize: 1,
      uploadedBy: people.member.id,
    }))
  );
  await owner.insert(db.documents).values(
    cases.map(({ people, tenantId, claimId, sharedDocument }) => ({
      id: sharedDocument,
      tenantId,
      entityType: 'claim' as const,
      entityId: claimId,
      fileName: `${CASE_MARKER}.pdf`,
      mimeType: 'application/pdf',
      fileSize: 1,
      storagePath: `synthetic/${sharedDocument}.pdf`,
      uploadedBy: people.member.id,
    }))
  );
  await owner.insert(db.claimMessages).values(
    cases.flatMap(({ key, people, tenantId, claimId, publicMessage, internalMessage }) => [
      {
        ...{ id: publicMessage, tenantId, claimId, senderId: people.member.id, createdAt: now },
        content: `${CASE_MARKER} message ${key}`,
      },
      {
        ...{ id: internalMessage, tenantId, claimId, senderId: people.staff.id, isInternal: true },
        content: `${CASE_MARKER} internal ${key}`,
        createdAt: new Date(now.getTime() + 1000),
      },
    ])
  );
  await owner.insert(db.serviceUsage).values({
    id: f.usageId,
    tenantId: f.home,
    userId: employee.id,
    subscriptionId: f.subscriptionId,
    serviceCode: `staff_recovery_matter:${f.cases.submitted.claimId}`,
    usedAt: now,
  });
}

export async function seedPilotRoles(owner: Owner, db: typeof Database, f: PilotRoles) {
  const now = new Date();
  await seedPeople(owner, db, f, now);
  await seedCompany(owner, db, f, now);
  await seedCases(owner, db, f, now);
}

/**
 * Children first. The home tenant and its legal entity stay behind: the entity opened an exchange
 * rate book, which is append-only. Their names are unique to the run, on a disposable database.
 */
export async function removePilotRoles(owner: Owner, db: typeof Database, f: PilotRoles) {
  const tenants = [f.home, f.foreign];
  const children = [
    db.serviceUsage,
    db.claimMessages,
    db.documents,
    db.claimDocuments,
    db.claims,
    db.subscriptions,
    db.sponsorRosterEntries,
    db.sponsorTerms,
    db.sponsors,
    db.membershipPlans,
    db.memberLeads,
    db.user,
    db.branches,
  ];
  await children.reduce<Promise<unknown>>(
    (done, table) => done.then(() => owner.delete(table).where(inArray(table.tenantId, tenants))),
    Promise.resolve()
  );
  await owner.delete(db.tenants).where(eq(db.tenants.id, f.foreign));
}
