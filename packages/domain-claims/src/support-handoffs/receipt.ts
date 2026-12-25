import { and, desc, eq, supportHandoffs } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withTenant } from '@interdomestik/database/tenant-security';
import { inArray } from 'drizzle-orm';

import { isMemberUploadRole } from '../claims/member-upload-role';
import { ACTIVE_HANDOFF_STATUSES } from './types';

export type MemberSupportHandoffReceipt = {
  handoffId: string;
  subject: string;
  message: string;
  /** ISO time at which the message was stored. */
  createdAt: string;
  /** Whether the office has answered it. */
  answered: boolean;
};

/**
 * The member's own open message to the office as it is stored: the named one, or the latest.
 * The member and the tenant come from the session's authority only; null means that there is none.
 */
export async function getMemberSupportHandoffReceipt(
  authority: TenantAuthority,
  handoffId?: string
): Promise<MemberSupportHandoffReceipt | null> {
  const { tenantId, accessTenantId, purpose, principal } = readTenantAuthority(authority);
  if (
    purpose !== 'session' ||
    tenantId !== accessTenantId ||
    !principal ||
    !isMemberUploadRole(principal.role)
  ) {
    return null;
  }

  const [row] = await withTenantAuthority(authority, tx =>
    tx
      .select({
        handoffId: supportHandoffs.id,
        subject: supportHandoffs.subject,
        message: supportHandoffs.message,
        createdAt: supportHandoffs.createdAt,
        publicResponseAt: supportHandoffs.publicResponseAt,
      })
      .from(supportHandoffs)
      .where(
        withTenant(
          tenantId,
          supportHandoffs.tenantId,
          and(
            eq(supportHandoffs.memberId, principal.userId),
            inArray(supportHandoffs.status, ACTIVE_HANDOFF_STATUSES),
            handoffId === undefined ? undefined : eq(supportHandoffs.id, handoffId)
          )
        )
      )
      .orderBy(desc(supportHandoffs.createdAt), desc(supportHandoffs.id))
      .limit(1)
  );
  if (!row) return null;
  const { publicResponseAt, createdAt, ...receipt } = row;
  return { ...receipt, createdAt: createdAt.toISOString(), answered: publicResponseAt !== null };
}
