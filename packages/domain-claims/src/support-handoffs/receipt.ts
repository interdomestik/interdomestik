import { and, eq, supportHandoffs } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withTenant } from '@interdomestik/database/tenant-security';

import { isMemberUploadRole } from '../claims/member-upload-role';
import { supportHandoffIdOf } from './operation-id';

export type MemberSupportHandoffReceipt = {
  handoffId: string;
  subject: string;
  message: string;
  /** ISO time at which the message was stored. */
  createdAt: string;
  /** Whether the office has answered it. */
  answered: boolean;
  /** Whether the office has closed it. */
  closed: boolean;
};

/**
 * The member's own message to the office as it is stored under this id, also after it was closed.
 * The member and the tenant come from the session's authority only; null means that nothing of this
 * member is stored under the id.
 */
export async function getMemberSupportHandoffReceipt(
  authority: TenantAuthority,
  handoffId: string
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
        status: supportHandoffs.status,
      })
      .from(supportHandoffs)
      .where(
        withTenant(
          tenantId,
          supportHandoffs.tenantId,
          and(eq(supportHandoffs.memberId, principal.userId), eq(supportHandoffs.id, handoffId))
        )
      )
      .limit(1)
  );
  if (!row) return null;
  const { publicResponseAt, createdAt, status, ...receipt } = row;
  return {
    ...receipt,
    createdAt: createdAt.toISOString(),
    answered: publicResponseAt !== null,
    closed: status === 'closed',
  };
}

/** The message of one draft, asked for by the id of the draft and by nothing else. */
export function getMemberSupportHandoffReceiptOfDraft(
  authority: TenantAuthority,
  operationId: string
): Promise<MemberSupportHandoffReceipt | null> {
  return getMemberSupportHandoffReceipt(authority, supportHandoffIdOf(operationId));
}
