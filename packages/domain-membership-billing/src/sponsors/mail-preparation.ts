import {
  and,
  sql,
  eq,
  sponsorHandoverIntents,
  sponsorMailOutbox,
  type TenantTransaction,
  user,
} from '@interdomestik/database';
import { resolveRecipientLocale } from '@interdomestik/domain-communications/recipient-locale';
import { isExactEmailRecipient } from '@interdomestik/domain-communications/email';
import { type CoverageEntry, deriveEntryIntervals, entryEnd } from '../sponsor-coverage/evaluate';
import { parseTimestamp, readPersonCoverage } from '../sponsor-coverage/resolve';
import { checkSponsorMail, type SponsorMailCheck } from './mail-checks';
import type { MailFinish, MailRow } from './mail-outbox';
import { readEntryTarget } from './mail-target';
import { nonSponsorGrantsAccess } from './mail-producers';
import { readProvisioningFacts } from './provisioning-facts';
import { sponsorRosterRetentionDeadline } from './retention-plan';
import type { SponsorMailDeps } from './mail-sender';

export type PreparedMail = {
  /** The recipient's stored language, or the tenant's when none is stored. */
  locale: SponsorMailDeps['locale'];
  kind: MailRow['kind'];
  entryId: string | null;
  recipient: string | null;
  firstName: string | null;
  companyName: string;
  entityName: string;
  start: Date | null;
  end: Date | null;
  check: SponsorMailCheck;
  retentionDeadline: Date | null;
  sourceEnd?: Date | null;
  userId?: string | null;
};

async function readMailIntent(
  tx: TenantTransaction,
  tenantId: string,
  intentId: string | null,
  userId: string | null
): Promise<{ id: string } | undefined> {
  if (!intentId || !userId) return undefined;
  const [intent] = await tx
    .select({ id: sponsorHandoverIntents.id })
    .from(sponsorHandoverIntents)
    .where(
      and(
        eq(sponsorHandoverIntents.tenantId, tenantId),
        eq(sponsorHandoverIntents.id, intentId),
        eq(sponsorHandoverIntents.userId, userId)
      )
    );
  return intent;
}

function hasActivationCredential(
  kind: MailRow['kind'],
  userId: string | null,
  userExists: boolean,
  deps: SponsorMailDeps
): Promise<boolean> {
  if (kind !== 'activation' || !userId || !userExists) return Promise.resolve(false);
  return deps.hasCredential(userId);
}

async function readMailLocale(
  tx: TenantTransaction,
  tenantId: string,
  userId: string | null,
  userExists: boolean,
  check: SponsorMailCheck,
  deps: SponsorMailDeps
): Promise<SponsorMailDeps['locale']> {
  // A skipped delivery writes nothing, so a failing language read must not undo the skip.
  if (!check.send || !userId || !userExists) return deps.locale;
  try {
    return await resolveRecipientLocale(tx, tenantId, userId);
  } catch (error) {
    throw new MailLocaleUnavailable('locale_unavailable', { cause: error });
  }
}

async function readMailClock(tx: TenantTransaction, tenantId: string, id: string) {
  const [sample] = await tx
    .select({ at: sql<string>`clock_timestamp()::text` })
    .from(sponsorMailOutbox)
    .where(and(eq(sponsorMailOutbox.tenantId, tenantId), eq(sponsorMailOutbox.id, id)));
  if (!sample) throw new Error('Sponsor mail clock unavailable');
  return parseTimestamp(sample.at);
}

function assertMailOrigin(
  entryId: MailRow['rosterEntryId'],
  target: Awaited<ReturnType<typeof readEntryTarget>>
): void {
  if (entryId !== null && target?.entry.id !== entryId) {
    throw new Error('Sponsor mail originating entry or term unavailable');
  }
}

function preparedMailEnd(
  entry: CoverageEntry | null,
  target: Awaited<ReturnType<typeof readEntryTarget>>
): Date | null {
  if (entry) return entryEnd(entry);
  return target ? parseTimestamp(target.effectiveEnd) : null;
}

export class MailLocaleUnavailable extends Error {}

function liveWindowEnd(kind: MailRow['kind'], end: Date | null, intervalEnd?: Date) {
  switch (kind) {
    case 'handover_pending':
    case 'renewal_notice':
      return end;
    case 'activation':
    case 'handover_confirmed':
    case 'sponsor_notice':
      return intervalEnd ?? end;
    default:
      return null;
  }
}

function preparedSourceEnd(
  kind: MailRow['kind'],
  end: Date | null,
  intervalEnd: Date | undefined,
  target: Awaited<ReturnType<typeof readEntryTarget>>
) {
  const liveEnd = liveWindowEnd(kind, end, intervalEnd);
  const optOutEnd =
    kind === 'sponsor_notice' && target
      ? new Date(parseTimestamp(target.effectiveEnd).getTime() + 30 * 86_400_000)
      : null;
  const sourceEnds = [liveEnd, optOutEnd].filter((date): date is Date => date !== null);
  return sourceEnds.length ? new Date(Math.min(...sourceEnds.map(date => date.getTime()))) : null;
}

async function readMailAccount(
  tx: TenantTransaction,
  tenantId: string,
  userId: string,
  authorizing: boolean
) {
  const query = tx
    .select({ email: user.email })
    .from(user)
    .where(and(eq(user.tenantId, tenantId), eq(user.id, userId)));
  // Person and outbox locks come first. ROW SHARE is compatible with recovery's table lock.
  const [account] = await (authorizing ? query.for('share') : query);
  return account;
}

function storedRecipient(email: string | null | undefined) {
  if (email && !isExactEmailRecipient(email)) {
    return { state: 'skipped', reason: 'recipient_missing' } as const;
  }
  return { recipient: email ?? null };
}

export async function prepareMail(
  tx: TenantTransaction,
  tenantId: string,
  row: MailRow,
  deps: SponsorMailDeps,
  authorizing: boolean
): Promise<PreparedMail | MailFinish> {
  const target = row.rosterEntryId ? await readEntryTarget(tx, tenantId, row.rosterEntryId) : null;
  assertMailOrigin(row.rosterEntryId, target);
  const retentionDeadline = target ? sponsorRosterRetentionDeadline(target.termEnd) : null;
  const userId = target?.entry.userId ?? row.userId;
  const account = userId ? await readMailAccount(tx, tenantId, userId, authorizing) : undefined;
  const address = storedRecipient(userId ? account?.email : target?.entry.emailNormalized);
  if (address.state) return address;
  const { recipient } = address;
  const person = account && userId ? await readPersonCoverage(tx, tenantId, userId) : null;
  const entry = person?.entries.find(item => item.id === row.rosterEntryId) ?? null;
  const unbound =
    target && !userId ? await readProvisioningFacts(tx, tenantId, target.entry.id) : null;
  const intent = await readMailIntent(tx, tenantId, row.handoverIntentId, userId);
  const entries = person?.entries ?? [];
  const interval = entry ? deriveEntryIntervals(entries).get(entry.id) : null;
  const hasCredential = await hasActivationCredential(row.kind, userId, !!account, deps);
  const checkedAt = await readMailClock(tx, tenantId, row.id);
  if (retentionDeadline && retentionDeadline <= checkedAt) {
    return { state: 'skipped', reason: 'aged_mail' };
  }
  const check = checkSponsorMail(
    row.kind,
    {
      entry,
      entries,
      userId,
      userExists: !!account && (!row.handoverIntentId || !!intent),
      hasRecipient: !!recipient,
      entryExists: !!target,
      entryRevoked: !!target?.entry.revokedAt,
      termEffective: entry?.termEffective ?? !!unbound,
      optedOut: target?.entry.optedOutAt !== null && target?.entry.optedOutAt !== undefined,
      intentAddressed: row.handoverIntentId !== null,
      dispatchPeriodEndsAt: target?.dispatchPeriodEndsAt
        ? parseTimestamp(target.dispatchPeriodEndsAt)
        : null,
      hasCredential,
      nonSponsorCovered: nonSponsorGrantsAccess(person?.subscription ?? null, checkedAt),
    },
    checkedAt
  );
  const locale = await readMailLocale(tx, tenantId, userId, !!account, check, deps);
  const end = preparedMailEnd(entry, target);
  const sourceEnd = preparedSourceEnd(row.kind, end, interval?.end, target);
  return {
    locale,
    kind: row.kind,
    entryId: row.rosterEntryId,
    recipient,
    firstName: target?.entry.firstName ?? null,
    companyName: target?.companyName ?? '',
    entityName: target?.entityName ?? target?.legalEntityId ?? '',
    start: interval?.start ?? null,
    end,
    sourceEnd,
    userId,
    check,
    retentionDeadline,
  };
}
