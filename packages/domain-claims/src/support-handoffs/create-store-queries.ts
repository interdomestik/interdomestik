import {
  claims,
  desc,
  eq,
  subscriptions,
  supportHandoffs,
  type TenantTransaction,
} from '@interdomestik/database';
import type { ClaimStatus } from '@interdomestik/database/constants';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and } from 'drizzle-orm';
import { claimLifecycleStatusSql } from '../claims/lifecycle-read-sql';

export type ClaimContext = {
  id: string;
  branchId: string | null;
  staffId: string | null;
  status: ClaimStatus | null;
  createdAt: Date | string | null;
  updatedAt: Date | string | null;
  statusUpdatedAt: Date | string | null;
};

type SupportHandoffDb = Pick<TenantTransaction, 'select'>;

export async function getMemberSubscriptionBranch(
  database: SupportHandoffDb,
  args: { memberId: string; tenantId: string }
) {
  const [subscription] = await database
    .select({ branchId: subscriptions.branchId })
    .from(subscriptions)
    .where(
      withTenant(args.tenantId, subscriptions.tenantId, eq(subscriptions.userId, args.memberId))
    )
    .orderBy(desc(subscriptions.createdAt))
    .limit(1);

  return subscription?.branchId ?? null;
}

export async function getOwnedClaimContext(args: {
  database: SupportHandoffDb;
  claimId: string;
  memberId: string;
  tenantId: string;
}): Promise<ClaimContext | null> {
  const [claim] = await args.database
    .select({
      id: claims.id,
      branchId: claims.branchId,
      staffId: claims.staffId,
      status: claimLifecycleStatusSql(),
      createdAt: claims.createdAt,
      updatedAt: claims.updatedAt,
      statusUpdatedAt: claims.statusUpdatedAt,
    })
    .from(claims)
    .where(
      withTenant(
        args.tenantId,
        claims.tenantId,
        and(eq(claims.id, args.claimId), eq(claims.userId, args.memberId))
      )
    )
    .limit(1);

  return claim ?? null;
}

/** The member's own message under this id, whatever its state; the row of anyone else is not found. */
export async function getOwnStoredHandoff(
  database: SupportHandoffDb,
  args: { handoffId: string; memberId: string; tenantId: string }
) {
  const [stored] = await database
    .select({
      claimId: supportHandoffs.claimId,
      contactPreference: supportHandoffs.contactPreference,
      message: supportHandoffs.message,
      subject: supportHandoffs.subject,
    })
    .from(supportHandoffs)
    .where(
      withTenant(
        args.tenantId,
        supportHandoffs.tenantId,
        and(eq(supportHandoffs.id, args.handoffId), eq(supportHandoffs.memberId, args.memberId))
      )
    )
    .limit(1);

  return stored ?? null;
}
