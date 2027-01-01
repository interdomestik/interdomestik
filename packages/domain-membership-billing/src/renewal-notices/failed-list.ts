import {
  and,
  eq,
  membershipRenewalNotices as notices,
  or,
  sponsorMailOutbox as outbox,
  sponsorRosterEntries,
  sponsorTerms,
  sql,
  type TenantTransaction,
} from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { provesNotAccepted } from '@interdomestik/domain-communications/notification-deliveries';
import { ROLES } from '@interdomestik/shared-auth';
import { desc, isNotNull } from 'drizzle-orm';

import { lastCoveredDay } from '../port/calendar';
import { parseTimestamp } from '../sponsor-coverage/resolve';
import { sqlSponsorMailState } from '../sponsors/mail-state';
import { individualNotSent, sponsorDeliveryCause } from './merged-deliveries';

export type RenewalNoticeNeedingAttention = {
  id: string;
  /** `member`: the member's own membership. `company`: a membership paid by a company. */
  source: 'member' | 'company';
  /** Null for a company member who has no account yet. */
  memberUserId: string | null;
  periodEnd: string;
  attempts: number;
  lastErrorCode: string | null;
  /** `failed`: ended after the attempt limit. `needs_reconciliation`: authorized, never finished. */
  kind: 'failed' | 'needs_reconciliation';
  at: string | null;
  /** The stored code proves that the mail was not accepted; without it the mail may have arrived. */
  provenNotSent: boolean;
};

const STAFF_ROLES: ReadonlySet<string> = new Set([ROLES.staff, ROLES.tenant_admin]);

type Listed = { createdAt: number; notice: RenewalNoticeNeedingAttention };

async function readMemberNotices(tx: TenantTransaction, tenantId: string, limit: number) {
  const rows = await tx
    .select({
      id: notices.id,
      memberUserId: notices.memberUserId,
      periodEnd: notices.periodEnd,
      attempts: notices.attempts,
      lastErrorCode: notices.lastErrorCode,
      state: notices.state,
      leaseExpired: sql<boolean | null>`${notices.leaseUntil} <= statement_timestamp()`,
      terminalAt: notices.terminalAt,
      authorizedAt: notices.authorizedAt,
      createdAt: notices.createdAt,
    })
    .from(notices)
    .where(
      and(
        eq(notices.tenantId, tenantId),
        or(
          eq(notices.state, 'failed'),
          and(eq(notices.state, 'claimed'), isNotNull(notices.authorizedAt))
        )
      )
    )
    .orderBy(desc(notices.createdAt))
    .limit(limit);
  return rows.map(
    ({ state, leaseExpired, terminalAt, authorizedAt, createdAt, ...row }): Listed => ({
      createdAt: parseTimestamp(createdAt).getTime(),
      notice: {
        ...row,
        source: 'member',
        kind: state === 'failed' ? 'failed' : 'needs_reconciliation',
        at: state === 'failed' ? terminalAt : authorizedAt,
        provenNotSent: individualNotSent({ ...row, state, authorizedAt, leaseExpired }),
      },
    })
  );
}

/** The notice before the end of a company membership keeps its delivery in the company outbox. */
async function readCompanyNotices(tx: TenantTransaction, tenantId: string, limit: number) {
  const rows = await tx
    .select({
      id: outbox.id,
      memberUserId: sponsorRosterEntries.userId,
      end: sql<string>`coalesce(${sponsorTerms.terminatedEffectiveAt}, ${sponsorTerms.termEnd})`,
      attempts: outbox.attempts,
      lastErrorCode: outbox.lastErrorCode,
      state: outbox.state,
      at: sql<string | null>`case when ${outbox.state} = 'failed' then ${outbox.terminalAt}
        else coalesce(${outbox.terminalAt}, ${outbox.leaseUntil}) end`,
      createdAt: outbox.createdAt,
    })
    .from(outbox)
    .innerJoin(
      sponsorRosterEntries,
      and(
        eq(sponsorRosterEntries.tenantId, outbox.tenantId),
        eq(sponsorRosterEntries.id, outbox.rosterEntryId)
      )
    )
    .innerJoin(
      sponsorTerms,
      and(
        eq(sponsorTerms.tenantId, sponsorRosterEntries.tenantId),
        eq(sponsorTerms.id, sponsorRosterEntries.termId)
      )
    )
    .where(
      and(
        eq(outbox.tenantId, tenantId),
        eq(outbox.kind, 'renewal_notice'),
        or(
          eq(outbox.state, 'failed'),
          eq(outbox.state, sqlSponsorMailState.unconfirmed),
          and(
            eq(outbox.state, sqlSponsorMailState.dispatching),
            sql`${outbox.leaseUntil} <= statement_timestamp()`
          )
        )
      )
    )
    .orderBy(desc(outbox.createdAt))
    .limit(limit);
  return rows.map(({ end, state, lastErrorCode, createdAt, ...row }): Listed => ({
    createdAt: parseTimestamp(createdAt).getTime(),
    notice: {
      ...row,
      source: 'company',
      kind: state === 'failed' ? 'failed' : 'needs_reconciliation',
      lastErrorCode: sponsorDeliveryCause(state, lastErrorCode),
      provenNotSent: state === 'failed' && provesNotAccepted(lastErrorCode),
      periodEnd: lastCoveredDay(parseTimestamp(end)),
    },
  }));
}

/**
 * The membership notices an operator must look at, newest first, whoever pays the membership:
 * failed ones, and ones whose send was authorized but never finished (the provider outcome is
 * unknown, so they are never re-sent automatically). Only a staff or tenant-admin session may
 * read it.
 */
export async function listRenewalNoticesNeedingAttention(
  authority: TenantAuthority,
  limit = 50
): Promise<RenewalNoticeNeedingAttention[]> {
  const { tenantId, accessTenantId, purpose, principal } = readTenantAuthority(authority);
  if (
    purpose !== 'session' ||
    tenantId !== accessTenantId ||
    !principal?.role ||
    !STAFF_ROLES.has(principal.role)
  ) {
    throw new Error('Only staff or a tenant administrator may read renewal notices');
  }
  const size = Math.min(Math.max(limit, 1), 200);
  const rows = await withTenantAuthority(authority, async tx => {
    const member = await readMemberNotices(tx, tenantId, size);
    return [...member, ...(await readCompanyNotices(tx, tenantId, size))];
  });
  rows.sort((a, b) => b.createdAt - a.createdAt);
  return rows.slice(0, size).map(({ notice }) => notice);
}
