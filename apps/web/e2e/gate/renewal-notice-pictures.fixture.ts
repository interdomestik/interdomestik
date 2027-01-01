import {
  dbAdmin,
  eq,
  inArray,
  legalEntities,
  memberLeads,
  membershipPlans,
  membershipRenewalNotices,
  sponsorMailOutbox,
  sponsorRosterEntries,
  sponsors,
  sponsorTerms,
  sql,
  subscriptions,
  user,
} from '@interdomestik/database';
import { randomUUID } from 'node:crypto';
import { runSequentially } from '../utils/run-sequentially';
import type { BranchOverviewScopeFixture } from './branch-overview-scope.fixture';

type Scope = BranchOverviewScopeFixture;
type Writer = Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0];

export const longName = 'Ermira Valbona Dritëmalaj-Breglumi';
export const withoutAccount = 'Vesa Leka';

async function seedHeld(
  tx: Writer,
  tenantId: string,
  memberUserId: string,
  subscriptionId: string,
  days: readonly string[]
) {
  const rows = await tx
    .insert(membershipRenewalNotices)
    .values(
      days.map(periodEnd => ({
        id: randomUUID(),
        tenantId,
        memberUserId,
        subscriptionId,
        periodEnd,
      }))
    )
    .returning({ id: membershipRenewalNotices.id });
  const ownRows = inArray(
    membershipRenewalNotices.id,
    rows.map(row => row.id)
  );
  const lease = randomUUID();
  await tx
    .update(membershipRenewalNotices)
    .set({
      state: 'claimed',
      attempts: 1,
      leaseToken: lease,
      leaseUntil: sql`clock_timestamp() + interval '10 minutes'`,
    })
    .where(ownRows);
  await tx
    .update(membershipRenewalNotices)
    .set({
      authorizedAt: sql`clock_timestamp()`,
      transportDeadline: sql`clock_timestamp() + interval '1 minute'`,
      finishLease: lease,
    })
    .where(ownRows);
}

export async function withHeldPictureRows(
  fixture: Scope,
  run: (addMany: () => Promise<void>) => Promise<void>
) {
  const tenantId = fixture.tenantId;
  const people = [
    { id: fixture.profiles.own.id, name: 'Lir Uka', day: '2027-01-31', subscription: randomUUID() },
    {
      id: fixture.profiles.sibling.id,
      name: longName,
      day: '2027-01-29',
      subscription: randomUUID(),
    },
  ];
  const ownedSubscriptions = people.map(person => person.subscription);
  try {
    await dbAdmin.transaction(async tx => {
      await runSequentially(people, async person => {
        await tx.update(user).set({ name: person.name }).where(eq(user.id, person.id));
        await tx.insert(subscriptions).values({
          id: person.subscription,
          tenantId,
          userId: person.id,
          planId: 'standard',
          provider: 'cash',
        });
        await seedHeld(tx, tenantId, person.id, person.subscription, [person.day]);
      });
    });
    const { id, subscription } = people[0];
    const extraDays = Array.from({ length: 47 }, (_, index) =>
      new Date(Date.UTC(2027, 2, index + 1)).toISOString().slice(0, 10)
    );
    await run(() => dbAdmin.transaction(tx => seedHeld(tx, tenantId, id, subscription, extraDays)));
  } finally {
    await dbAdmin.transaction(async tx => {
      await tx
        .delete(membershipRenewalNotices)
        .where(inArray(membershipRenewalNotices.subscriptionId, ownedSubscriptions));
      await tx.delete(subscriptions).where(inArray(subscriptions.id, ownedSubscriptions));
    });
  }
}

type CompanyRow = {
  company: string;
  firstName: string;
  lastName: string;
  hasAccount: boolean;
  termEnd: string;
};

const companyRows: readonly CompanyRow[] = [
  {
    company: 'Filizi i Argjendtë',
    firstName: 'Vesa',
    lastName: 'Leka',
    hasAccount: false,
    termEnd: '2027-02-12T23:00:00Z',
  },
  {
    company: 'Ura e Kaltër',
    firstName: 'Nora',
    lastName: 'Bleta',
    hasAccount: true,
    termEnd: '2027-01-25T23:00:00Z',
  },
];

async function insertCompany(tx: Writer, fixture: Scope, id: string, row: CompanyRow) {
  const { tenantId } = fixture;
  const branchId = fixture.branches.own.id;
  const createdBy = fixture.agent.id;
  const plan = await tx.query.membershipPlans.findFirst({
    columns: { id: true, tier: true },
    where: eq(membershipPlans.tenantId, tenantId),
  });
  const entity = await tx.query.legalEntities.findFirst({
    columns: { id: true },
    where: eq(legalEntities.tenantId, tenantId),
  });
  if (!entity || !plan) throw new Error('Missing membership plan or legal entity for pictures');
  const email = `${id}@example.test`;
  if (row.hasAccount) {
    await tx.insert(user).values({
      id,
      tenantId,
      branchId,
      name: `${row.firstName} ${row.lastName}`,
      email,
      role: 'member',
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }
  await tx.insert(memberLeads).values({
    id,
    tenantId,
    branchId,
    agentId: createdBy,
    leadKind: 'company',
    companyName: row.company,
    firstName: 'Visual',
    lastName: 'Fixture',
    email,
    phone: '000000000',
    status: 'new',
    consentNoticeVersion: 'e2e-agent-notice-v1',
    consentCapturedAt: new Date(),
    consentCapturedBy: createdBy,
    captureChannel: 'agent_assisted',
  });
  await tx.insert(sponsors).values({
    id,
    tenantId,
    branchId,
    sourceLeadId: id,
    legalName: row.company,
    billingContactName: 'Visual Fixture',
    billingContactEmail: email,
    createdBy,
  });
  await tx.insert(sponsorTerms).values({
    id,
    tenantId,
    sponsorId: id,
    termStart: '2026-01-01T00:00:00Z',
    termEnd: row.termEnd,
    legalEntityId: entity.id,
    planKey: plan.id,
    planId: plan.tier,
    createdBy,
  });
  await tx.insert(sponsorRosterEntries).values({
    id,
    tenantId,
    termId: id,
    firstName: row.firstName,
    lastName: row.lastName,
    userId: row.hasAccount ? id : null,
    emailNormalized: email,
    addedBy: createdBy,
  });
  await tx.insert(sponsorMailOutbox).values({
    id,
    tenantId,
    rosterEntryId: id,
    kind: 'renewal_notice',
    state: 'failed',
    lastErrorCode: 'smtp_unreachable',
    idempotencyKey: id,
    attempts: 3,
    terminalAt: new Date().toISOString(),
  });
}

export async function withCompanyPictureRows(
  fixture: Scope,
  error: boolean,
  run: () => Promise<void>
) {
  // An unreadable company end triggers only the renewal panel's reader. The original views read
  // delivery status without reading this date. This is confined to the disposable browser database.
  const rows = error ? [{ ...companyRows[0], termEnd: 'infinity' }] : companyRows;
  const companies = rows.map(row => ({ id: `renewal-pictures-${randomUUID()}`, row }));
  const ids = companies.map(company => company.id);
  try {
    await dbAdmin.transaction(tx =>
      runSequentially(companies, ({ id, row }) => insertCompany(tx, fixture, id, row))
    );
    await run();
  } finally {
    await dbAdmin.transaction(async tx => {
      await tx.delete(sponsorMailOutbox).where(inArray(sponsorMailOutbox.id, ids));
      await tx.delete(sponsorRosterEntries).where(inArray(sponsorRosterEntries.id, ids));
      await tx.delete(sponsorTerms).where(inArray(sponsorTerms.id, ids));
      await tx.delete(sponsors).where(inArray(sponsors.id, ids));
      await tx.delete(memberLeads).where(inArray(memberLeads.id, ids));
      await tx.delete(user).where(inArray(user.id, ids));
    });
  }
}
