import { and, eq, membershipRenewalNotices as notices, or } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { ROLES } from '@interdomestik/shared-auth';
import { desc, isNotNull } from 'drizzle-orm';

export type RenewalNoticeNeedingAttention = {
  id: string;
  memberUserId: string;
  periodEnd: string;
  attempts: number;
  lastErrorCode: string | null;
  /** `failed`: ended after the attempt limit. `needs_reconciliation`: authorized, never finished. */
  kind: 'failed' | 'needs_reconciliation';
  at: string | null;
};

const STAFF_ROLES: ReadonlySet<string> = new Set([ROLES.staff, ROLES.tenant_admin]);

/**
 * The notices an operator must look at, newest first: failed ones, and ones whose send was
 * authorized but never finished (the provider outcome is unknown, so they are never re-sent
 * automatically). Only a staff or tenant-admin session may read it.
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
  const rows = await withTenantAuthority(authority, tx =>
    tx
      .select({
        id: notices.id,
        memberUserId: notices.memberUserId,
        periodEnd: notices.periodEnd,
        attempts: notices.attempts,
        lastErrorCode: notices.lastErrorCode,
        state: notices.state,
        terminalAt: notices.terminalAt,
        authorizedAt: notices.authorizedAt,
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
      .limit(Math.min(Math.max(limit, 1), 200))
  );
  return rows.map(row => ({
    id: row.id,
    memberUserId: row.memberUserId,
    periodEnd: row.periodEnd,
    attempts: row.attempts,
    lastErrorCode: row.lastErrorCode,
    kind: row.state === 'failed' ? 'failed' : 'needs_reconciliation',
    at: row.state === 'failed' ? row.terminalAt : row.authorizedAt,
  }));
}
