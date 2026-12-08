import {
  and,
  asc,
  claimDocuments,
  claimInformationRequestEvidence,
  claimInformationRequests,
  claims,
  desc,
  eq,
} from '@interdomestik/database';
import { withTenant } from '@interdomestik/database/tenant-security';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import type { ClaimStatus } from '@interdomestik/database/constants';
import {
  enqueueInformationRequestCreatedNotification,
  lockClaimNotificationRecipient,
} from '@interdomestik/domain-communications/notification-deliveries';
import { z } from 'zod';
import { LIFECYCLE_ACTIVE_STATUSES } from './lifecycle-read-sql';
import { CLAIM_STATUS_LIFECYCLE_STATE_MAP } from './lifecycle-state';
import type { ClaimsSession } from './types';

/**
 * Staff collect information while a case is open: every active status, never a member's draft or a
 * closed (resolved, rejected) case. Reopening a closed case is a status transition, not a request.
 */
export const INFORMATION_REQUEST_STATUSES: readonly ClaimStatus[] = LIFECYCLE_ACTIVE_STATUSES;

export function allowsInformationRequest(caseState: string, recoveryState: string): boolean {
  return INFORMATION_REQUEST_STATUSES.some(status => {
    const states = CLAIM_STATUS_LIFECYCLE_STATE_MAP[status];
    return (
      states.caseLifecycleState === caseState && states.recoveryLifecycleState === recoveryState
    );
  });
}

const publicText = z
  .string()
  .trim()
  .min(1)
  .max(1000)
  .refine(value => !value.includes('\u0000'));
export const informationRequestInput = z
  .object({
    claimId: z.string().min(1).max(200),
    correlationId: z.uuid(),
    requestedInformation: publicText,
    explanationForMember: publicText,
    dueAt: z.iso.datetime({ offset: true }).refine(value => Number.isFinite(Date.parse(value))),
  })
  .strict();

export type InformationRequestInput = z.infer<typeof informationRequestInput>;
export type InformationRequestResult =
  | { success: true; requestId: string }
  | { success: false; error: 'invalid_input' | 'access_denied' | 'invalid_state' | 'conflict' };

export async function createInformationRequest(
  session: ClaimsSession | null,
  authority: TenantAuthority | null,
  input: unknown
): Promise<InformationRequestResult> {
  if (session?.user.role !== 'staff' || !authority) {
    return { success: false, error: 'access_denied' };
  }
  const { tenantId } = readTenantAuthority(authority);
  const parsed = informationRequestInput.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const data = parsed.data;
  const actorId = session.user.id;
  return withTenantAuthority(authority, async tx => {
    const [claim] = await tx
      .select({
        staffId: claims.staffId,
        userId: claims.userId,
        title: claims.title,
        caseState: claims.caseLifecycleState,
        recoveryState: claims.recoveryLifecycleState,
      })
      .from(claims)
      .where(withTenant(tenantId, claims.tenantId, eq(claims.id, data.claimId)))
      .for('update');
    if (claim?.staffId !== actorId) return { success: false, error: 'access_denied' };

    const correlationScope = withTenant(
      tenantId,
      claimInformationRequests.tenantId,
      eq(claimInformationRequests.correlationId, data.correlationId)
    );
    const dueAt = new Date(data.dueAt);
    const matches = (row: typeof claimInformationRequests.$inferSelect): boolean =>
      row.claimId === data.claimId &&
      row.createdByStaffId === actorId &&
      row.requestedInformation === data.requestedInformation &&
      row.explanationForMember === data.explanationForMember &&
      row.dueAt.getTime() === dueAt.getTime();
    const replay = (row: typeof claimInformationRequests.$inferSelect): InformationRequestResult =>
      matches(row) ? { success: true, requestId: row.id } : { success: false, error: 'conflict' };
    const [existing] = await tx.select().from(claimInformationRequests).where(correlationScope);
    if (existing) return replay(existing);
    // The SLA posture stays 'incomplete' (database check); only the admitted statuses widen.
    if (!allowsInformationRequest(claim.caseState, claim.recoveryState)) {
      return { success: false, error: 'invalid_state' };
    }
    // A request the member cannot be told about is not opened: the owner must be routable here.
    const member = await lockClaimNotificationRecipient(tx, tenantId, claim.userId);
    if (!member) return { success: false, error: 'invalid_state' };
    const [created] = await tx
      .insert(claimInformationRequests)
      .values({
        ...data,
        tenantId,
        dueAt,
        responsibleStaffId: actorId,
        createdByStaffId: actorId,
        slaPosture: 'incomplete',
        status: 'open',
      })
      .onConflictDoNothing({
        target: [claimInformationRequests.tenantId, claimInformationRequests.correlationId],
      })
      .returning({ id: claimInformationRequests.id });
    if (created) {
      // Same transaction: the member's notice commits with the request or not at all.
      await enqueueInformationRequestCreatedNotification(tx, {
        tenantId,
        claimId: data.claimId,
        requestId: created.id,
        claimTitle: claim.title,
        recipientId: member.id,
      });
      return { success: true, requestId: created.id };
    }
    const [concurrent] = await tx.select().from(claimInformationRequests).where(correlationScope);
    return concurrent ? replay(concurrent) : { success: false, error: 'conflict' };
  });
}

/** Both reads are ownership-scoped, including when a caller supplies another claim ID. */
export async function getInformationRequests(
  session: ClaimsSession | null,
  authority: TenantAuthority | null,
  claimId: string
) {
  const actor = session?.user;
  if (!actor || !authority || !['staff', 'member', 'user'].includes(actor.role ?? '')) return [];
  const { tenantId } = readTenantAuthority(authority);
  return withTenantAuthority(authority, async tx => {
    const rows = await tx
      // Public projection excludes private correlation and staff identity.
      .select({
        requestId: claimInformationRequests.id,
        requestedInformation: claimInformationRequests.requestedInformation,
        explanationForMember: claimInformationRequests.explanationForMember,
        dueAt: claimInformationRequests.dueAt,
        status: claimInformationRequests.status,
        fulfilledAt: claimInformationRequests.fulfilledAt,
        fulfilledDocumentId: claimInformationRequests.fulfilledDocumentId,
        slaPosture: claimInformationRequests.slaPosture,
        createdAt: claimInformationRequests.createdAt,
        documentId: claimInformationRequestEvidence.documentId,
        documentName: claimDocuments.name,
        submittedAt: claimInformationRequestEvidence.submittedAt,
        acknowledgedAt: claimInformationRequestEvidence.acknowledgedAt,
      })
      .from(claimInformationRequests)
      .innerJoin(
        claims,
        and(
          eq(claims.id, claimInformationRequests.claimId),
          eq(claims.tenantId, claimInformationRequests.tenantId)
        )
      )
      .leftJoin(
        claimInformationRequestEvidence,
        and(
          eq(claimInformationRequestEvidence.tenantId, claimInformationRequests.tenantId),
          eq(claimInformationRequestEvidence.claimId, claimInformationRequests.claimId),
          eq(claimInformationRequestEvidence.requestId, claimInformationRequests.id)
        )
      )
      .leftJoin(
        claimDocuments,
        and(
          eq(claimDocuments.tenantId, claimInformationRequestEvidence.tenantId),
          eq(claimDocuments.claimId, claimInformationRequestEvidence.claimId),
          eq(claimDocuments.id, claimInformationRequestEvidence.documentId)
        )
      )
      .where(
        withTenant(
          tenantId,
          claimInformationRequests.tenantId,
          and(
            eq(claimInformationRequests.claimId, claimId),
            actor.role === 'staff' ? eq(claims.staffId, actor.id) : eq(claims.userId, actor.id)
          )
        )
      )
      .orderBy(
        desc(claimInformationRequests.createdAt),
        desc(claimInformationRequests.id),
        asc(claimInformationRequestEvidence.submittedAt)
      );
    const requests = new Map<
      string,
      Omit<PublicInformationRequest, 'progress'> & {
        progress?: PublicInformationRequest['progress'];
      }
    >();
    for (const row of rows) {
      const request = requests.get(row.requestId) ?? {
        requestId: row.requestId,
        requestedInformation: row.requestedInformation,
        explanationForMember: row.explanationForMember,
        dueAt: row.dueAt.toISOString(),
        status: row.status,
        fulfilledAt: row.fulfilledAt?.toISOString() ?? null,
        fulfilledDocumentId: row.fulfilledDocumentId ?? null,
        slaPosture: row.slaPosture,
        createdAt: row.createdAt.toISOString(),
        evidence: [],
      };
      if (row.documentId && row.documentName && row.submittedAt) {
        request.evidence.push({
          documentId: row.documentId,
          documentName: row.documentName,
          submittedAt: row.submittedAt.toISOString(),
          acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
        });
      }
      requests.set(row.requestId, request);
    }
    return [...requests.values()].map(request => {
      let progress: PublicInformationRequest['progress'] = 'submitted';
      if (request.evidence.length === 0) progress = 'awaiting_evidence';
      else if (request.evidence.every(item => item.acknowledgedAt)) progress = 'acknowledged';

      return { ...request, progress };
    });
  });
}

export type InformationRequestEvidence = {
  documentId: string;
  documentName: string;
  submittedAt: string;
  acknowledgedAt: string | null;
};

export type PublicInformationRequest = {
  requestId: string;
  requestedInformation: string;
  explanationForMember: string;
  dueAt: string;
  status: 'open' | 'fulfilled';
  fulfilledAt: string | null;
  fulfilledDocumentId: string | null;
  slaPosture: 'incomplete';
  createdAt: string;
  evidence: InformationRequestEvidence[];
  progress: 'awaiting_evidence' | 'submitted' | 'acknowledged';
};
