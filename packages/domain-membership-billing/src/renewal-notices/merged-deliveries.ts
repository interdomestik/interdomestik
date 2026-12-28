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
  deliveryOrder,
  deliveryRanks,
  safeFailureCause,
  type DeliveryPage,
} from '@interdomestik/domain-communications/notification-deliveries';
import { ROLES } from '@interdomestik/shared-auth';
import { and, eq, isNotNull, ne, or, sql } from 'drizzle-orm';

const ADMIN_ROLES: ReadonlySet<string> = new Set([
  ROLES.admin,
  ROLES.tenant_admin,
  ROLES.super_admin,
]);

async function readSponsorDeliveries(
  tx: TenantTransaction,
  tenantId: string,
  page: DeliveryPage,
  company: boolean
) {
  const rank = company ? deliveryRanks.company : deliveryRanks.sponsor;
  const order = deliveryOrder(outbox.createdAt, outbox.id, rank, page.cursor);
  const unknown = sql`coalesce(${outbox.lastErrorCode} IN ('send_failed', 'send_exception'), false)`;
  const failed = eq(outbox.state, 'failed');
  const status =
    page.status === 'failed'
      ? and(failed, sql`NOT ${unknown}`)
      : or(
          and(failed, unknown),
          and(eq(outbox.state, 'claimed'), sql`${outbox.leaseUntil} <= statement_timestamp()`)
        );
  const rows = await tx
    .select({
      id: outbox.id,
      kind: outbox.kind,
      attempts: outbox.attempts,
      createdAt: order.createdAt,
      terminalAt: sql<string | null>`coalesce(${outbox.terminalAt}, ${outbox.leaseUntil})`,
      code: outbox.lastErrorCode,
    })
    .from(outbox)
    .where(
      and(
        eq(outbox.tenantId, tenantId),
        company ? eq(outbox.kind, 'renewal_notice') : ne(outbox.kind, 'renewal_notice'),
        status,
        order.before
      )
    )
    .orderBy(...order.order)
    .limit(page.limit + 1);
  return rows.map(({ code, kind, ...row }) => ({
    ...row,
    kind: kind === 'renewal_notice' ? ('company_renewal' as const) : kind,
    rank,
    channel: 'email' as const,
    claimId: null,
    redrive: false,
    cause: page.status === 'failed' ? safeFailureCause(code) : ('acceptance_unknown' as const),
  }));
}

async function readIndividualDeliveries(
  tx: TenantTransaction,
  tenantId: string,
  page: DeliveryPage
) {
  const rank = deliveryRanks.individual;
  const order = deliveryOrder(notices.createdAt, notices.id, rank, page.cursor);
  const status =
    page.status === 'failed'
      ? eq(notices.state, 'failed')
      : and(
          eq(notices.state, 'claimed'),
          isNotNull(notices.authorizedAt),
          sql`${notices.leaseUntil} <= statement_timestamp()`
        );
  const rows = await tx
    .select({
      id: notices.id,
      attempts: notices.attempts,
      createdAt: order.createdAt,
      terminalAt: sql<string | null>`coalesce(${notices.terminalAt}, ${notices.authorizedAt})`,
      code: notices.lastErrorCode,
    })
    .from(notices)
    .where(and(eq(notices.tenantId, tenantId), status, order.before))
    .orderBy(...order.order)
    .limit(page.limit + 1);
  return rows.map(({ code, ...row }) => ({
    ...row,
    rank,
    channel: 'email' as const,
    kind: 'individual_renewal' as const,
    claimId: null,
    redrive: false,
    cause: page.status === 'failed' ? safeFailureCause(code) : ('finish_missing' as const),
  }));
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
  const sponsor = await readSponsorDeliveries(tx, accessTenantId, page, false);
  if (principal.role !== ROLES.tenant_admin || tenantId !== accessTenantId) return sponsor;
  const individual = await readIndividualDeliveries(tx, tenantId, page);
  const company = await readSponsorDeliveries(tx, tenantId, page, true);
  return [...sponsor, ...individual, ...company];
}
