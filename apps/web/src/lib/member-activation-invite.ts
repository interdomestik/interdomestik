import { isEmailSuppressed } from '@interdomestik/domain-communications/email';
import { requestPasswordResetOnboarding } from '@/app/api/webhooks/paddle/paddle-onboarding';
import { coerceTenantId } from '@/lib/tenant/tenant-hosts';
import {
  isActivationMailBinding,
  withActivationMailBinding,
  type ActivationBinding,
} from './auth/mail-delivery-binding';
import { closeUnsentActivation } from './auth/mail-delivery';

export type MemberActivationInviteResult =
  | { sent: true }
  | { sent: false; reason: 'unknown_tenant' | 'delivery_failed' | 'email_suppressed' };

/**
 * Invites a converted member to set their password (owner decision B, ACQ-2b2). The recipient
 * comes from the committed conversion; the link is the existing password-reset flow on the
 * member's tenant host or this deployment's shared origin, as for Paddle onboarding, and is never
 * issued when no origin of this deployment can be established. A tracked invite reports the
 * exact callback's delivery. The sponsor and Paddle callers still use the existing reset request.
 */
export async function sendMemberActivationInvite(params: {
  email: string;
  tenantId: string;
  delivery?: ActivationBinding;
}): Promise<MemberActivationInviteResult> {
  // An unknown tenant never falls back to another tenant's host.
  const tenantId = coerceTenantId(params.tenantId);
  if (!tenantId) return { sent: false, reason: 'unknown_tenant' };
  if (params.delivery) {
    if (
      !isActivationMailBinding(params.delivery) ||
      params.delivery.email !== params.email ||
      params.delivery.tenantId !== tenantId
    ) {
      return { sent: false, reason: 'delivery_failed' };
    }
    return sendTrackedActivation(params.delivery);
  }
  if (isEmailSuppressed(params.email, true)) return { sent: false, reason: 'email_suppressed' };
  try {
    await requestPasswordResetOnboarding({ email: params.email, tenantId });
    return { sent: true };
  } catch {
    return { sent: false, reason: 'delivery_failed' };
  }
}

async function sendTrackedActivation(
  binding: ActivationBinding
): Promise<MemberActivationInviteResult> {
  const scope: Parameters<typeof withActivationMailBinding>[0] = { binding };
  const { email, tenantId } = binding;
  const suppressed = isEmailSuppressed(email, true);
  if (!suppressed) {
    try {
      await withActivationMailBinding(scope, () =>
        requestPasswordResetOnboarding({ email, tenantId })
      );
    } catch {
      console.error('Auth mail delivery incident', {
        kind: 'activation',
        reason: 'reset_request_failed',
      });
    }
  }
  const result = await (scope.result ?? closeUnsentActivation(binding, suppressed));
  if (result === 'sent') return { sent: true };
  return { sent: false, reason: result === 'suppressed' ? 'email_suppressed' : 'delivery_failed' };
}
