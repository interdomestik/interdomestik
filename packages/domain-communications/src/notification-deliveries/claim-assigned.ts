import type { TenantTransaction } from '@interdomestik/database';
import { enqueueClaimInboxNotification } from './in-app';

/**
 * In-app notice to a newly assigned staff member, written in the assignment transaction. The caller
 * has already locked the recipient as staff of this tenant. One row per assignment: the id carries
 * the assignment time, so a retry of the same assignment keeps the first row.
 */
export async function enqueueClaimAssignedNotification(
  tx: TenantTransaction,
  args: { tenantId: string; claimId: string; claimTitle: string; staffId: string; assignedAt: Date }
): Promise<void> {
  const { tenantId, claimId, staffId } = args;
  await enqueueClaimInboxNotification(tx, {
    id: `ntf_claim_assigned:${tenantId}:${claimId}:${staffId}:${args.assignedAt.getTime()}`,
    tenantId,
    userId: staffId,
    type: 'claim_assigned',
    title: 'Claim assigned',
    content: `Update on: ${args.claimTitle}`,
    actionUrl: `/staff/claims/${claimId}`,
    previewRestricted: false,
  });
}
