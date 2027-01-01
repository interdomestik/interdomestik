import { provesNotAccepted } from '@interdomestik/domain-communications/types';
import {
  membershipRenewalNotices as notices,
  sponsorMailOutbox as outbox,
} from '@interdomestik/database/schema';
import type { TenantTransaction } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import {
  deliveryRanks,
  safeFailureCause,
  type DeliveryPage,
} from '@interdomestik/domain-communications/notification-deliveries';
import { ROLES } from '@interdomestik/shared-auth';
import { and, desc, eq, inArray, isNotNull, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import { sqlSponsorMailState, type SponsorMailState } from '../sponsors/mail-state';
import { definiteAuthorizedRenewalFailureCodes } from './recovery';

const ADMIN_ROLES: ReadonlySet<string> = new Set([
  ROLES.admin,
  ROLES.tenant_admin,
  ROLES.super_admin,
]);

function readSponsorDeliveries(tx: TenantTransaction, tenantId: string, page: DeliveryPage) {
  return readOutboxDeliveries(
    tx,
    tenantId,
    page,
    deliveryRanks.sponsor,
    ne(outbox.kind, 'renewal_notice')
  );
}

function readCompanyDeliveries(tx: TenantTransaction, tenantId: string, page: DeliveryPage) {
  return readOutboxDeliveries(
    tx,
    tenantId,
    page,
    deliveryRanks.company,
    eq(outbox.kind, 'renewal_notice')
  );
}

async function readOutboxDeliveries(
  tx: TenantTransaction,
  tenantId: string,
  page: DeliveryPage,
  rank: typeof deliveryRanks.sponsor | typeof deliveryRanks.company,
  kindFilter: SQL
) {
  const { cursor, status } = page;
  const rows = await tx
    .select({
      id: outbox.id,
      kind: outbox.kind,
      state: outbox.state,
      code: outbox.lastErrorCode,
      attempts: outbox.attempts,
      createdAt: sql<string>`to_char(${outbox.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      terminalAt: sql<string | null>`coalesce(${outbox.terminalAt}, ${outbox.leaseUntil})`,
    })
    .from(outbox)
    .where(
      and(
        eq(outbox.tenantId, tenantId),
        kindFilter,
        status === 'failed'
          ? eq(outbox.state, 'failed')
          : or(
              eq(outbox.state, sqlSponsorMailState.unconfirmed),
              and(
                eq(outbox.state, sqlSponsorMailState.dispatching),
                sql`${outbox.leaseUntil} <= statement_timestamp()`
              )
            ),
        cursor &&
          or(
            lt(outbox.createdAt, cursor.createdAt),
            rank < cursor.rank ? eq(outbox.createdAt, cursor.createdAt) : undefined,
            rank === cursor.rank
              ? and(
                  eq(outbox.createdAt, cursor.createdAt),
                  sql`(${outbox.id}::text) COLLATE "C" < ${cursor.id}`
                )
              : undefined
          )
      )
    )
    .orderBy(desc(outbox.createdAt), desc(sql`(${outbox.id}::text) COLLATE "C"`))
    .limit(page.limit + 1);
  return rows.map(({ kind, state, code, ...row }) => ({
    ...row,
    kind: kind === 'renewal_notice' ? ('company_renewal' as const) : kind,
    rank,
    channel: 'email' as const,
    claimId: null,
    redrive: false,
    cause: sponsorDeliveryCause(state, code),
  }));
}

export function sponsorDeliveryCause(state: SponsorMailState, code: string | null) {
  if (state === 'failed' && provesNotAccepted(code)) return safeFailureCause(code);
  return state === 'dispatching' ? 'finish_missing' : 'acceptance_unknown';
}

async function readIndividualDeliveries(
  tx: TenantTransaction,
  tenantId: string,
  page: DeliveryPage
) {
  const rank = deliveryRanks.individual;
  const { cursor, status } = page;
  const rows = await tx
    .select({
      id: notices.id,
      attempts: notices.attempts,
      createdAt: sql<string>`to_char(${notices.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      terminalAt: sql<string | null>`coalesce(${notices.terminalAt}, ${notices.authorizedAt})`,
      code: notices.lastErrorCode,
    })
    .from(notices)
    .where(
      and(
        eq(notices.tenantId, tenantId),
        individualDeliveryStatus(status),
        cursor &&
          or(
            lt(notices.createdAt, cursor.createdAt),
            rank < cursor.rank ? eq(notices.createdAt, cursor.createdAt) : undefined,
            rank === cursor.rank
              ? and(
                  eq(notices.createdAt, cursor.createdAt),
                  sql`(${notices.id}::text) COLLATE "C" < ${cursor.id}`
                )
              : undefined
          )
      )
    )
    .orderBy(desc(notices.createdAt), desc(sql`(${notices.id}::text) COLLATE "C"`))
    .limit(page.limit + 1);
  return rows.map(({ code, ...row }) => ({
    ...row,
    rank,
    channel: 'email' as const,
    kind: 'individual_renewal' as const,
    claimId: null,
    redrive: false,
    cause: individualDeliveryCause(status, code),
  }));
}

/**
 * The `failed` rows of the list below, decided on one row that was read: with a proof code, a failed
 * notice and an expired authorized one were not sent.
 */
export function individualNotSent(notice: {
  state: string;
  authorizedAt: string | null;
  leaseExpired: boolean | null;
  lastErrorCode: string | null;
}) {
  const { state, authorizedAt, leaseExpired, lastErrorCode } = notice;
  if (lastErrorCode === null) return false;
  if (state === 'failed') return provesNotAccepted(lastErrorCode);
  const expired = state === 'claimed' && authorizedAt !== null && leaseExpired === true;
  return expired && definiteAuthorizedRenewalFailureCodes.includes(lastErrorCode);
}

function individualDeliveryStatus(status: DeliveryPage['status']) {
  const expiredAuthorization = and(
    eq(notices.state, 'claimed'),
    isNotNull(notices.authorizedAt),
    sql`${notices.leaseUntil} <= statement_timestamp()`
  );
  if (status === 'failed') {
    return or(
      eq(notices.state, 'failed'),
      and(
        expiredAuthorization,
        inArray(notices.lastErrorCode, definiteAuthorizedRenewalFailureCodes)
      )
    );
  }
  return and(
    expiredAuthorization,
    sql`NOT coalesce(${notices.lastErrorCode} in ${definiteAuthorizedRenewalFailureCodes}, false)`
  );
}

function individualDeliveryCause(status: DeliveryPage['status'], code: string | null) {
  if (status === 'failed') {
    // Guard 0124 stores SMTP connection failures and refusals under the same code.
    if (code === 'smtp_pre_acceptance') return 'transport_unavailable';
    return provesNotAccepted(code) ? safeFailureCause(code) : 'acceptance_unknown';
  }
  return code === null ? ('finish_missing' as const) : ('acceptance_unknown' as const);
}

export async function projectBillingDeliveries(
  tx: TenantTransaction,
  authority: TenantAuthority,
  page: DeliveryPage
) {
  const { tenantId, accessTenantId, purpose, principal } = readTenantAuthority(authority);
  if (purpose !== 'session' || !principal?.role || !ADMIN_ROLES.has(principal.role)) {
    throw new Error('An administrator session is required for delivery reads');
  }
  const ownTenantAdmin = principal.role === ROLES.tenant_admin && tenantId === accessTenantId;
  const sponsor = await readSponsorDeliveries(tx, accessTenantId, page);
  if (!ownTenantAdmin) return sponsor;
  const individual = await readIndividualDeliveries(tx, tenantId, page);
  const company = await readCompanyDeliveries(tx, tenantId, page);
  return [...sponsor, ...individual, ...company];
}
