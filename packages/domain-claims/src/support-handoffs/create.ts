import type { TenantAuthority } from '@interdomestik/database/tenant-authority';

import { withRefusalDetail } from '../refusal-detail';
import { parseMemberSupportHandoffInput } from './create-input';
import { persistMemberSupportHandoff } from './create-store';
import { supportHandoffIdOf } from './operation-id';
import {
  type CreateSupportHandoffInput,
  type SupportHandoffActionResult,
  type SupportHandoffDeps,
  type SupportHandoffSession,
} from './types';

export async function createMemberSupportHandoffCore(
  params: {
    authority: TenantAuthority | null;
    input: CreateSupportHandoffInput & Record<string, unknown>;
    requestHeaders?: Headers;
    session: SupportHandoffSession | null;
  },
  deps: SupportHandoffDeps = {}
): Promise<SupportHandoffActionResult<{ id: string }> & { targetRefused?: string }> {
  const { authority } = params;
  if (
    !authority ||
    (params.session?.user?.role !== 'member' && params.session?.user?.role !== 'user')
  ) {
    return { success: false, error: 'Unauthorized' };
  }

  const memberId = params.session.user.id;
  const parsed = parseMemberSupportHandoffInput(params.input);
  if (!parsed.success) return parsed;

  const handoffId = supportHandoffIdOf(parsed.operationId);
  const now = new Date();
  const persisted = await persistMemberSupportHandoff({
    authority,
    contactPreference: parsed.contactPreference,
    handoffId,
    memberBranchId: params.session.user.branchId,
    memberId,
    message: parsed.message,
    now,
    requestedClaimId: parsed.requestedClaimId,
    sourceClaimId: parsed.sourceClaimId,
    sourceHint: parsed.sourceHint,
    subject: parsed.subject,
  });

  if (!persisted.success) {
    const failure = { success: false as const, error: persisted.error, code: persisted.code };
    return 'targetRefused' in persisted
      ? withRefusalDetail(failure, 'targetRefused', persisted.targetRefused)
      : failure;
  }
  // The first sending has written the message and its audit record.
  if (persisted.replayed) return { success: true, data: { id: handoffId } };

  if (deps.logAuditEvent) {
    await deps.logAuditEvent({
      actorId: memberId,
      actorRole: params.session.user.role,
      authority,
      action: 'support_handoff.created',
      entityType: 'support_handoff',
      entityId: handoffId,
      metadata: {
        claimId: persisted.claimId,
        source: persisted.source,
        urgency: persisted.signals.urgency,
        trustRisk: persisted.signals.trustRisk,
      },
      headers: params.requestHeaders,
    });
  }

  return { success: true, data: { id: handoffId } };
}
