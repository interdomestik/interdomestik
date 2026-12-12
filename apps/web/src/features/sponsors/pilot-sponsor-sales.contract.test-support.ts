import {
  finishSaleDuringPilotFlip,
  flipPilotSales,
  openPilotSalesContract,
  pilotSalesContractEnabled,
} from '@/actions/__tests__/pilot-sales.contract-test-support';
import { assertNewSalesOpen } from '@interdomestik/database/pilot-switch';
import {
  auditLog,
  memberCounters,
  sponsorMailOutbox,
  sponsorRevisionDecisions,
  sponsorRosterEntries,
  subscriptions,
  user,
} from '@interdomestik/database/schema';
import type { TenantTransaction } from '@interdomestik/database/tenant';
import { eq } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  sponsorFixture,
  withSponsors,
  type AdminDb,
  type Contract,
  type Fixture,
  type Term,
} from './__tests__/pilot-sponsor-sales.contract-test-support';

const request = vi.hoisted(() => ({
  authenticate: vi.fn(),
  hold: undefined as ((tx: TenantTransaction) => Promise<void>) | undefined,
}));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: request.authenticate }));
vi.mock('@interdomestik/database/pilot-switch', async original => {
  const actual = await original<typeof import('@interdomestik/database/pilot-switch')>();
  const check: typeof assertNewSalesOpen = async (tx, tenantId) => {
    await actual.assertNewSalesOpen(tx, tenantId);
    await request.hold?.(tx);
  };
  return { ...actual, assertNewSalesOpen: check };
});

async function entryState(db: AdminDb, entry: Fixture['entries'][number]) {
  const [roster] = await db
    .select({
      outcome: sponsorRosterEntries.outcome,
      userId: sponsorRosterEntries.userId,
      startsAt: sponsorRosterEntries.startsAt,
      conflictDecision: sponsorRosterEntries.conflictDecision,
    })
    .from(sponsorRosterEntries)
    .where(eq(sponsorRosterEntries.id, entry.id));
  const members = await db.select({ id: user.id }).from(user).where(eq(user.email, entry.email));
  const coverage = await db
    .select({ provider: subscriptions.provider })
    .from(subscriptions)
    .innerJoin(user, eq(user.id, subscriptions.userId))
    .where(eq(user.email, entry.email));
  const mail = await db
    .select({ id: sponsorMailOutbox.id })
    .from(sponsorMailOutbox)
    .where(eq(sponsorMailOutbox.rosterEntryId, entry.id));
  return { roster, members, coverage, mail };
}

function decisionForm(fixture: Fixture, term: Term, decision: 'approved' | 'rejected') {
  const form = new FormData();
  form.set('sponsorId', fixture.sponsorId);
  form.set('termId', term.id);
  form.set('revisionId', term.revisionId);
  form.set('decision', decision);
  form.set('invoiceReference', decision === 'approved' ? 'Fixture invoice' : '');
  return form;
}
export function registerSponsorSalesCases(mode: 'serial' | 'race') {
  describe.runIf(pilotSalesContractEnabled)(
    'sponsor sales under a restricted PostgreSQL role',
    () => {
      let contract: Contract | undefined;
      beforeAll(async () => {
        contract = await openPilotSalesContract();
      });
      afterAll(async () => {
        await contract?.close();
      });

      if (mode === 'serial') {
        it('leaves a member with expired Paddle coverage pending without mail while sales are closed', async () => {
          const { dbAdmin } = contract!;
          const year = randomInt(2200, 9000);
          const now = new Date(Date.UTC(year, 0, 15, 12));
          const fixture = sponsorFixture({
            tenantId: 'tenant_ks',
            enabled: false,
            termCount: 1,
            entryCount: 1,
            year,
          });
          const [entry] = fixture.entries;
          const memberId = `${fixture.prefix}-member`;
          const { runSponsorProvisioning } =
            await import('@interdomestik/domain-membership-billing/sponsors/sponsor-jobs');

          await withSponsors(dbAdmin, [fixture], async () => {
            await dbAdmin.transaction(async tx => {
              await tx.insert(user).values({
                id: memberId,
                tenantId: fixture.tenantId,
                branchId: fixture.branchId,
                role: 'member',
                name: 'Pilot sponsor fixture member',
                email: entry.email,
                emailVerified: true,
                createdAt: now,
                updatedAt: now,
              });
              await tx.insert(subscriptions).values({
                id: `${memberId}-subscription`,
                tenantId: fixture.tenantId,
                userId: memberId,
                status: 'expired',
                provider: 'paddle',
                providerSubscriptionId: `${memberId}-paddle`,
                currentPeriodEnd: new Date(fixture.terms[0].start),
                planId: 'standard',
                planKey: fixture.planKey,
              });
              await tx
                .update(sponsorRosterEntries)
                .set({ userId: memberId })
                .where(eq(sponsorRosterEntries.id, entry.id));
            });

            expect(await runSponsorProvisioning(fixture.work, { now, limit: 1 })).toEqual({
              processed: 1,
              failed: 0,
              outcomes: { sales_closed: 1 },
            });
            expect(await entryState(dbAdmin, entry)).toEqual({
              roster: {
                outcome: 'pending',
                userId: memberId,
                startsAt: null,
                conflictDecision: null,
              },
              members: [{ id: memberId }],
              coverage: [{ provider: 'paddle' }],
              mail: [],
            });
          });
        }, 30_000);
      }
      if (mode === 'race') {
        it('provisions an admitted entry and leaves later entries pending after the stop', async () => {
          const { dbAdmin } = contract!;
          const year = randomInt(2200, 9000);
          // A dedicated future year keeps existing live roster work out of the pass and isolates the
          // member number generated by the successful fixture.
          expect(
            await dbAdmin.select().from(memberCounters).where(eq(memberCounters.year, year))
          ).toEqual([]);
          const now = new Date(Date.UTC(year, 0, 15, 12));
          const a = sponsorFixture({
            tenantId: 'tenant_ks',
            enabled: false,
            termCount: 1,
            entryCount: 1,
            year,
          });
          const b = sponsorFixture({
            tenantId: 'tenant_mk',
            enabled: true,
            termCount: 1,
            entryCount: 2,
            year,
          });
          const { runSponsorProvisioning } =
            await import('@interdomestik/domain-membership-billing/sponsors/sponsor-jobs');
          const untouched = {
            roster: { outcome: 'pending', userId: null, startsAt: null, conflictDecision: null },
            members: [],
            coverage: [],
            mail: [],
          };
          try {
            await withSponsors(dbAdmin, [a, b], async () => {
              expect(await runSponsorProvisioning(a.work, { now, limit: 1 })).toEqual({
                processed: 1,
                failed: 0,
                outcomes: { sales_closed: 1 },
              });
              expect(await entryState(dbAdmin, a.entries[0])).toEqual(untouched);
              expect(
                await finishSaleDuringPilotFlip({
                  dbAdmin,
                  operatorAuthority: b.operator,
                  expectedRevision: 1,
                  intercept: hold => {
                    request.hold = hold;
                  },
                  sell: () => runSponsorProvisioning(b.work, { now, limit: 2 }),
                })
              ).toEqual({ processed: 2, failed: 0, outcomes: { seated: 1, sales_closed: 1 } });
              const admitted = await entryState(dbAdmin, b.entries[0]);
              expect(admitted.members).toHaveLength(1);
              expect(admitted.roster).toMatchObject({
                outcome: 'seated',
                userId: admitted.members[0].id,
                startsAt: expect.any(String),
                conflictDecision: 'accepted',
              });
              expect(admitted.coverage).toEqual([{ provider: 'group_sponsor' }]);
              expect(admitted.mail).toHaveLength(4);
              expect(await entryState(dbAdmin, b.entries[1])).toEqual(untouched);
            });
          } finally {
            await dbAdmin.delete(memberCounters).where(eq(memberCounters.year, year));
          }
        }, 30_000);

        it('refuses company approval while closed, permits rejection and serializes approval with a flip', async () => {
          const { dbAdmin } = contract!;
          const fixture = sponsorFixture({
            tenantId: 'tenant_mk',
            enabled: false,
            termCount: 3,
            year: 2200,
          });
          const [first, rejected, later] = fixture.terms;
          const { sponsorAction } = await import('./actions');
          request.authenticate.mockResolvedValue({
            authority: fixture.staff,
            session: { user: { id: fixture.staffId, role: 'staff', tenantId: fixture.tenantId } },
          });
          const decide = (term: Term, decision: 'approved' | 'rejected') =>
            sponsorAction('decideRevision', null, decisionForm(fixture, term, decision));
          const decisions = (term: Term) =>
            dbAdmin
              .select({ decision: sponsorRevisionDecisions.decision })
              .from(sponsorRevisionDecisions)
              .where(eq(sponsorRevisionDecisions.revisionId, term.revisionId));
          const audits = (term: Term) =>
            dbAdmin
              .select({ id: auditLog.id })
              .from(auditLog)
              .where(eq(auditLog.entityId, term.revisionId));

          await withSponsors(dbAdmin, [fixture], async () => {
            expect(await decide(first, 'approved')).toEqual({ ok: false, error: 'CLOSED' });
            expect(await decisions(first)).toEqual([]);
            expect(await audits(first)).toEqual([]);
            expect(await decide(rejected, 'rejected')).toMatchObject({ ok: true });
            expect(await decisions(rejected)).toEqual([{ decision: 'rejected' }]);

            await flipPilotSales(fixture.operator, true, 1);
            expect(
              await finishSaleDuringPilotFlip({
                dbAdmin,
                operatorAuthority: fixture.operator,
                expectedRevision: 2,
                intercept: hold => {
                  request.hold = hold;
                },
                sell: () => decide(first, 'approved'),
              })
            ).toMatchObject({ ok: true });
            expect(await decisions(first)).toEqual([{ decision: 'approved' }]);
            expect(await audits(first)).toHaveLength(1);
            expect(await decide(later, 'approved')).toEqual({ ok: false, error: 'CLOSED' });
            expect(await decisions(later)).toEqual([]);
            expect(await audits(later)).toEqual([]);
          });
        }, 30_000);
      }
    }
  );
}
