import {
  and,
  asc,
  eq,
  legalEntities,
  sponsorHandoverIntents,
  sponsorMailOutbox,
  sponsorRosterEntries,
  sponsors,
  sponsorTerms,
  sql,
  type TenantTransaction,
} from '@interdomestik/database';
import { lockSponsorEntryIdentity } from '@interdomestik/database/sponsor-locks';
import { lockPerson } from './handover-worker';
import type { MailRow } from './mail-outbox';

export async function lockMailSiblings(tx: TenantTransaction, tenantId: string, row: MailRow) {
  if (row.kind !== 'activation' || !row.rosterEntryId) return;
  await tx
    .select({ id: sponsorMailOutbox.id })
    .from(sponsorMailOutbox)
    .where(
      and(
        eq(sponsorMailOutbox.tenantId, tenantId),
        eq(sponsorMailOutbox.rosterEntryId, row.rosterEntryId),
        eq(sponsorMailOutbox.kind, 'activation')
      )
    )
    .orderBy(asc(sponsorMailOutbox.id))
    .for('update');
}

type EntryTarget = {
  entry: typeof sponsorRosterEntries.$inferSelect;
  companyName: string;
  entityName: string | null;
  legalEntityId: string;
  dispatchPeriodEndsAt: string | null;
  effectiveEnd: string;
  termEnd: string;
};
export async function readEntryTarget(
  tx: TenantTransaction,
  tenantId: string,
  entryId: string
): Promise<EntryTarget | null> {
  const [row] = await tx
    .select({
      entry: sponsorRosterEntries,
      companyName: sponsors.legalName,
      entityName: legalEntities.legalName,
      legalEntityId: sponsorTerms.legalEntityId,
      dispatchPeriodEndsAt: sponsorHandoverIntents.dispatchPeriodEndsAt,
      effectiveEnd: sql<string>`coalesce(${sponsorTerms.terminatedEffectiveAt}, ${sponsorTerms.termEnd})`,
      termEnd: sponsorTerms.termEnd,
    })
    .from(sponsorRosterEntries)
    .innerJoin(
      sponsorTerms,
      and(
        eq(sponsorTerms.tenantId, sponsorRosterEntries.tenantId),
        eq(sponsorTerms.id, sponsorRosterEntries.termId)
      )
    )
    .innerJoin(
      sponsors,
      and(eq(sponsors.tenantId, sponsorTerms.tenantId), eq(sponsors.id, sponsorTerms.sponsorId))
    )
    .leftJoin(
      legalEntities,
      and(
        eq(legalEntities.tenantId, sponsorTerms.tenantId),
        eq(legalEntities.id, sponsorTerms.legalEntityId)
      )
    )
    .leftJoin(
      sponsorHandoverIntents,
      and(
        eq(sponsorHandoverIntents.tenantId, sponsorRosterEntries.tenantId),
        eq(sponsorHandoverIntents.id, sponsorRosterEntries.handoverIntentId)
      )
    )
    .where(and(eq(sponsorRosterEntries.tenantId, tenantId), eq(sponsorRosterEntries.id, entryId)));
  return row ?? null;
}

export async function lockMailInputs(
  tx: TenantTransaction,
  tenantId: string,
  row: Pick<MailRow, 'rosterEntryId' | 'userId'>
) {
  const target = row.rosterEntryId ? await readEntryTarget(tx, tenantId, row.rosterEntryId) : null;
  const userId = target?.entry.userId ?? row.userId;
  if (userId) {
    await lockPerson(tx, tenantId, userId);
  } else if (target) {
    if (!target.entry.emailHmac) throw new Error('Missing sponsor mail identity');
    await lockSponsorEntryIdentity(tx, target.entry.emailHmac);
    await tx
      .select({ id: sponsorTerms.id })
      .from(sponsorTerms)
      .where(and(eq(sponsorTerms.tenantId, tenantId), eq(sponsorTerms.id, target.entry.termId)))
      .orderBy(asc(sponsorTerms.id))
      .for('share');
    await tx
      .select({ id: sponsorRosterEntries.id })
      .from(sponsorRosterEntries)
      .where(
        and(
          eq(sponsorRosterEntries.tenantId, tenantId),
          eq(sponsorRosterEntries.id, target.entry.id)
        )
      )
      .for('update');
  }
  const current = row.rosterEntryId ? await readEntryTarget(tx, tenantId, row.rosterEntryId) : null;
  if (
    current?.entry.userId !== target?.entry.userId ||
    current?.entry.emailHmac !== target?.entry.emailHmac ||
    current?.entry.termId !== target?.entry.termId
  ) {
    throw new Error('Sponsor mail origin changed while locking');
  }
}
