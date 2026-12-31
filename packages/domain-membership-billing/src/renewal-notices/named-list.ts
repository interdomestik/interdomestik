import {
  and,
  eq,
  inArray,
  sponsorMailOutbox,
  sponsorRosterEntries,
  sponsors,
  sponsorTerms,
  user,
  type TenantTransaction,
} from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { ROLES } from '@interdomestik/shared-auth';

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

function readMemberNames(tx: TenantTransaction, tenantId: string, memberIds: string[]) {
  return tx
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(and(eq(user.tenantId, tenantId), inArray(user.id, memberIds)));
}

function readCompanyNames(tx: TenantTransaction, tenantId: string, noticeIds: string[]) {
  return tx
    .select({
      id: sponsorMailOutbox.id,
      firstName: sponsorRosterEntries.firstName,
      lastName: sponsorRosterEntries.lastName,
      revokedAt: sponsorRosterEntries.revokedAt,
      company: sponsors.legalName,
      memberUserId: sponsorRosterEntries.userId,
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
    .where(and(eq(sponsorMailOutbox.tenantId, tenantId), inArray(sponsorMailOutbox.id, noticeIds)));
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
  const namesByMember = new Map(members.map(row => [row.id, row.name]));
  const namesByNotice = new Map(companies.map(row => [row.id, row]));

  return notices.map(({ id, source, memberUserId, kind, periodEnd, attempts }) => {
    const basics = { kind, periodEnd, attempts };
    if (source === 'member') {
      const person = namesByMember.get(memberUserId ?? '') ?? null;
      return { ...basics, person, company: null, memberUserId: person ? memberUserId : null };
    }
    const row = namesByNotice.get(id);
    const person =
      row?.revokedAt === null
        ? [row.firstName, row.lastName].filter(Boolean).join(' ').trim() || null
        : null;
    return {
      ...basics,
      person,
      company: row?.company ?? null,
      memberUserId: person ? (row?.memberUserId ?? null) : null,
    };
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
