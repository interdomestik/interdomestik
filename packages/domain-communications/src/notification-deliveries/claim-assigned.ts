import type { TenantTransaction } from '@interdomestik/database';
import type { StaffOnlyNotificationType } from '../notifications/audience';
import { enqueueClaimInboxNotification } from './in-app';

/**
 * In-app notice to a newly assigned staff member, written in the assignment transaction. The caller
 * has already locked the recipient as staff of this tenant. One row per assignment: the id is the
 * assignment's own audit row id, never a clock reading.
 */
export async function enqueueClaimAssignedNotification(
  tx: TenantTransaction,
  args: {
    tenantId: string;
    claimId: string;
    claimTitle: string;
    staffId: string;
    assignmentAuditId: string;
  }
): Promise<void> {
  const { tenantId, claimId, staffId } = args;
  await enqueueClaimInboxNotification(tx, {
    id: `ntf_claim_assigned:${tenantId}:${args.assignmentAuditId}`,
    tenantId,
    userId: staffId,
    type: 'claim_assigned' satisfies StaffOnlyNotificationType,
    title: 'Claim assigned',
    content: `Update on: ${args.claimTitle}`,
    actionUrl: `/staff/claims/${claimId}`,
    previewRestricted: false,
  });
}
