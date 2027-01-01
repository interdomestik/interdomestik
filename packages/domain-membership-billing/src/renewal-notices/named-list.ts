import {
  and,
  eq,
  ERASURE_REDACTED_VALUE,
  inArray,
  sponsorMailOutbox,
  sponsorRosterEntries,
  sponsors,
  sponsorTerms,
  sql,
  user,
  type TenantTransaction,
} from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { provesNotAccepted } from '@interdomestik/domain-communications/notification-deliveries';
import { ROLES } from '@interdomestik/shared-auth';
import { alias } from 'drizzle-orm/pg-core';

import { OPT_OUT_CONFIRMATION_KEY } from '../sponsors/mail-outbox';
import {
  listRenewalNoticesNeedingAttention,
  type RenewalNoticeNeedingAttention,
} from './failed-list';

export type NamedRenewalNotice = Pick<
  RenewalNoticeNeedingAttention,
  'kind' | 'periodEnd' | 'attempts'
> & {
  person: string | null;
  company: string | null;
  memberUserId: string | null;
};

type RecipientRow = {
  name: string | null;
  memberUserId: string | null;
  accountName: string | null;
  revokedAt?: string | null;
  optedOutAt?: string | null;
  leftCompanyAt?: string | null;
  confirmationId?: string | null;
};

export function nameRenewalNoticeRecipient(
  row: RecipientRow | undefined
): Pick<NamedRenewalNotice, 'person' | 'memberUserId'> {
  if (
    row?.name?.trim() &&
    (row.memberUserId === null || row.accountName !== null) &&
    row.accountName !== ERASURE_REDACTED_VALUE &&
    !row.revokedAt &&
    !row.optedOutAt &&
    !row.leftCompanyAt &&
    !row.confirmationId
  ) {
    return { person: row.name, memberUserId: row.memberUserId };
  }
  return { person: null, memberUserId: null };
}

function readMemberNames(tx: TenantTransaction, tenantId: string, memberIds: string[]) {
  return tx
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(and(eq(user.tenantId, tenantId), inArray(user.id, memberIds)));
}

function readCompanyNames(tx: TenantTransaction, tenantId: string, noticeIds: string[]) {
  const confirmation = alias(sponsorMailOutbox, 'opt_out_confirmation');
  const { prefix, suffix } = OPT_OUT_CONFIRMATION_KEY;
  return tx
    .select({
      id: sponsorMailOutbox.id,
      firstName: sponsorRosterEntries.firstName,
      lastName: sponsorRosterEntries.lastName,
      revokedAt: sponsorRosterEntries.revokedAt,
      optedOutAt: sponsorRosterEntries.optedOutAt,
      leftCompanyAt: sponsorRosterEntries.leftCompanyAt,
      company: sponsors.legalName,
      memberUserId: sponsorRosterEntries.userId,
      accountName: user.name,
      confirmationId: confirmation.id,
    })
    .from(sponsorMailOutbox)
    .innerJoin(
      sponsorRosterEntries,
      and(
        eq(sponsorRosterEntries.tenantId, sponsorMailOutbox.tenantId),
        eq(sponsorRosterEntries.id, sponsorMailOutbox.rosterEntryId)
      )
    )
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
      user,
      and(
        eq(user.tenantId, sponsorRosterEntries.tenantId),
        eq(user.id, sponsorRosterEntries.userId)
      )
    )
    .leftJoin(
      confirmation,
      and(
        eq(confirmation.tenantId, sponsorRosterEntries.tenantId),
        eq(confirmation.idempotencyKey, sql`${prefix} || ${sponsorRosterEntries.id} || ${suffix}`)
      )
    )
    .where(and(eq(sponsorMailOutbox.tenantId, tenantId), inArray(sponsorMailOutbox.id, noticeIds)));
}

/** "Not sent" needs proof. A failed notice without it may have arrived, as the delivery list says. */
export function provenNoticeKind({
  kind,
  lastErrorCode,
}: Pick<
  RenewalNoticeNeedingAttention,
  'kind' | 'lastErrorCode'
>): RenewalNoticeNeedingAttention['kind'] {
  return kind === 'failed' && provesNotAccepted(lastErrorCode) ? kind : 'needs_reconciliation';
}

async function nameNotices(
  tx: TenantTransaction,
  tenantId: string,
  notices: RenewalNoticeNeedingAttention[]
): Promise<NamedRenewalNotice[]> {
  const memberIds = notices.flatMap(({ source, memberUserId }) =>
    source === 'member' && memberUserId !== null ? [memberUserId] : []
  );
  const companyIds = notices.filter(notice => notice.source === 'company').map(notice => notice.id);
  const members = memberIds.length ? await readMemberNames(tx, tenantId, memberIds) : [];
  const companies = companyIds.length ? await readCompanyNames(tx, tenantId, companyIds) : [];
  const namesByMember = new Map(
    members.map(({ id, name }) => [id, { name, accountName: name, memberUserId: id }])
  );
  const namesByNotice = new Map(companies.map(row => [row.id, row]));

  return notices.map(({ id, source, memberUserId, periodEnd, attempts, ...outcome }) => {
    const basics = { kind: provenNoticeKind(outcome), periodEnd, attempts };
    if (source === 'member') {
      const recipient = nameRenewalNoticeRecipient(namesByMember.get(memberUserId ?? ''));
      return { ...basics, company: null, ...recipient };
    }
    const row = namesByNotice.get(id);
    const recipient = nameRenewalNoticeRecipient(
      row && { ...row, name: [row.firstName, row.lastName].join(' ').trim() }
    );
    return { ...basics, company: row?.company ?? null, ...recipient };
  });
}

export async function listNamedRenewalNotices(
  authority: TenantAuthority,
  limit?: number
): Promise<NamedRenewalNotice[]> {
  const { tenantId, accessTenantId, principal, purpose } = readTenantAuthority(authority);
  if (
    purpose !== 'session' ||
    tenantId !== accessTenantId ||
    principal?.role !== ROLES.tenant_admin
  )
    throw new Error('Only an own-tenant administrator may read named renewal notices');

  const notices = await listRenewalNoticesNeedingAttention(authority, limit);
  if (notices.length === 0) return [];
  return await withTenantAuthority(authority, tx => nameNotices(tx, tenantId, notices));
}
