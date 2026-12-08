import type { TenantTransaction } from '@interdomestik/database';
import { auditLog } from '@interdomestik/database/schema';
import { ROLES } from '@interdomestik/shared-auth';
import { randomUUID } from 'node:crypto';
import { lockClaimNotificationRecipient } from './claim-owner';
import { enqueueClaimInboxNotification } from './in-app';

type RequestScope = { tenantId: string; claimId: string; requestId: string; claimTitle: string };

/**
 * In-app only. The e-mail outbox admits a fixed set of kinds (notification_deliveries_kind_check);
 * information requests are not among them, so no e-mail delivery is queued here.
 */
async function recordUnrouted(
  tx: TenantTransaction,
  { tenantId, requestId }: RequestScope,
  kind: string
) {
  // db-access-guard: tenant-scoped -- reason: tenant from the command's transaction
  await tx.insert(auditLog).values({
    id: randomUUID(),
    tenantId,
    action: 'notification.unrouted',
    entityType: 'claim_information_request',
    entityId: requestId,
    metadata: { kind },
  });
}

/** The claim's member learns of a new request; one row per request (replays keep the first). */
export async function enqueueInformationRequestCreatedNotification(
  tx: TenantTransaction,
  scope: RequestScope & { memberId: string }
): Promise<boolean> {
  const { tenantId, claimId, requestId, claimTitle } = scope;
  const recipient = await lockClaimNotificationRecipient(tx, tenantId, scope.memberId);
  if (!recipient) {
    await recordUnrouted(tx, scope, 'document_requested');
    return false;
  }
  await enqueueClaimInboxNotification(tx, {
    id: `ntf_information_request:${tenantId}:${requestId}:in_app`,
    tenantId,
    userId: recipient.id,
    type: 'document_requested',
    title: 'Documents requested',
    content: `Update on: ${claimTitle}`,
    actionUrl: `/member/claims/${claimId}`,
    previewRestricted: false,
  });
  return true;
}

/** The claim's current assignee learns of a member answer; one row per answered document. */
export async function enqueueInformationRequestAnsweredNotification(
  tx: TenantTransaction,
  scope: RequestScope & { documentId: string; staffId: string | null }
): Promise<boolean> {
  const { tenantId, claimId, requestId, claimTitle, documentId } = scope;
  const recipient = scope.staffId
    ? await lockClaimNotificationRecipient(tx, tenantId, scope.staffId)
    : undefined;
  if (recipient?.role !== ROLES.staff) {
    await recordUnrouted(tx, scope, 'information_request_answered');
    return false;
  }
  await enqueueClaimInboxNotification(tx, {
    id: `ntf_information_request_answered:${tenantId}:${requestId}:${documentId}:${recipient.id}`,
    tenantId,
    userId: recipient.id,
    type: 'information_request_answered',
    title: 'Information received',
    content: `Update on: ${claimTitle}`,
    actionUrl: `/staff/claims/${claimId}`,
    previewRestricted: false,
  });
  return true;
}
