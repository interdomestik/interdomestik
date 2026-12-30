import { isEmailSuppressed } from '@interdomestik/domain-communications/email';
import { sendMemberActivationInvite } from '@/lib/member-activation-invite';
import type { ProtectedActionContext } from '@/lib/safe-action';
import { auditLog, user } from '@interdomestik/database/schema';
import { leadPaymentAttempts, memberLeads } from '@interdomestik/database/schema/leads';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { and, eq, gt } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import {
  hasHeldActivationInvite,
  reserveActivationInvite,
  RESEND_ACTIVATION_INVITE_ACTION,
} from './activation-invite-outcome';
import type { ActivationBinding } from '@/lib/auth/mail-delivery-binding';
import type { z } from 'zod';
import type { resendActivationInviteSchema } from '../schemas';
import {
  canResendActivationInvite,
  resolveVerificationReadScope,
  withSessionStaffBranch,
} from '../queries/read-access';

export { RESEND_ACTIVATION_INVITE_ACTION } from './activation-invite-outcome';
export const RESEND_ACTIVATION_INVITE_COOLDOWN_MS = 60_000;

export type ResendActivationInviteResult =
  | { success: true; invite: 'sent' | 'skipped' }
  | { success: false; error: 'not_found' | 'already_active' | 'cooldown' | 'delivery_failed' };

type Admission = { ok: true; delivery: ActivationBinding } | ResendActivationInviteResult;

/**
 * Resends the activation invite of a member converted from an approved cash attempt who has not
 * yet proven their mailbox (a crash or delivery failure between commit and send). The recipient is
 * the committed member's own email, never caller input. Every resend is audited and rate-limited
 * per attempt; the audit row carries no email.
 */
export async function resendActivationInviteCore(
  ctx: ProtectedActionContext,
  input: z.infer<typeof resendActivationInviteSchema>
): Promise<ResendActivationInviteResult> {
  const { tenantId, session, authority } = ctx;
  if (!canResendActivationInvite(ctx.userRole)) return { success: false, error: 'not_found' };
  const scope = resolveVerificationReadScope(withSessionStaffBranch(ctx));
  if (scope.kind === 'none') return { success: false, error: 'not_found' };

  const admission: Admission = await withTenantAuthority(authority, async tx => {
    // Serializes concurrent resends of one attempt so the cooldown below cannot be raced.
    const [locked] = await tx
      .select({ leadId: leadPaymentAttempts.leadId, status: leadPaymentAttempts.status })
      .from(leadPaymentAttempts)
      .where(
        and(eq(leadPaymentAttempts.id, input.attemptId), eq(leadPaymentAttempts.tenantId, tenantId))
      )
      .for('update');
    if (locked?.status !== 'succeeded') return { success: false, error: 'not_found' };

    // Keep the converted lead stable through the outcome reservation and resend audit.
    const [lead] = await tx
      .select({
        branchId: memberLeads.branchId,
        convertedUserId: memberLeads.convertedUserId,
      })
      .from(memberLeads)
      .where(
        and(
          eq(memberLeads.id, locked.leadId),
          eq(memberLeads.tenantId, tenantId),
          eq(memberLeads.status, 'converted')
        )
      )
      .for('update');
    if (
      lead?.convertedUserId === null ||
      !lead ||
      (scope.kind === 'branch' && lead.branchId !== scope.branchId)
    ) {
      return { success: false, error: 'not_found' };
    }

    const [row] = await tx
      .select({ memberId: user.id, email: user.email, emailVerified: user.emailVerified })
      .from(user)
      .where(and(eq(user.id, lead.convertedUserId), eq(user.tenantId, tenantId)))
      .limit(1);
    if (!row) return { success: false, error: 'not_found' };
    if (row.emailVerified) return { success: false, error: 'already_active' };
    if (isEmailSuppressed(row.email, true)) return { success: true, invite: 'skipped' };

    const since = new Date(Date.now() - RESEND_ACTIVATION_INVITE_COOLDOWN_MS);
    const [recent] = await tx
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenantId, tenantId),
          eq(auditLog.action, RESEND_ACTIVATION_INVITE_ACTION),
          eq(auditLog.entityType, 'payment_attempt'),
          eq(auditLog.entityId, input.attemptId),
          gt(auditLog.createdAt, since)
        )
      )
      .limit(1);
    if (recent) return { success: false, error: 'cooldown' };

    if (await hasHeldActivationInvite(tx, tenantId, row.memberId)) {
      return { success: false, error: 'delivery_failed' };
    }
    const auditId = nanoid();
    const delivery = await reserveActivationInvite(
      tx,
      {
        tenantId,
        subject: row.memberId,
        email: row.email,
      },
      auditId
    );
    if (!delivery) return { success: false, error: 'delivery_failed' };

    // db-access-guard: tenant-scoped -- reason: tenant proof is enforced inside transaction by values or where clause
    await tx.insert(auditLog).values({
      id: auditId,
      tenantId,
      actorId: session.user.id,
      actorRole: session.user.role,
      action: RESEND_ACTIVATION_INVITE_ACTION,
      entityType: 'payment_attempt',
      entityId: input.attemptId,
      metadata: { memberId: row.memberId, outcomeTracked: true, outcomeId: delivery.id },
      createdAt: new Date(),
    });
    return { ok: true, delivery };
  });

  if (!('ok' in admission)) return admission;
  const { delivery } = admission;
  const invite = await sendMemberActivationInvite({ email: delivery.email, tenantId, delivery });
  if (invite.sent) return { success: true, invite: 'sent' };
  if (invite.reason === 'email_suppressed') return { success: true, invite: 'skipped' };
  console.error('Member activation invite resend failed', {
    reason: invite.reason,
  });
  return { success: false, error: 'delivery_failed' };
}
