import { isEmailSuppressed } from '@interdomestik/domain-communications/email';
import { requestPasswordResetOnboarding } from '@/app/api/webhooks/paddle/paddle-onboarding';
import { resolveTenantEmailOrigins } from '@/lib/email-link-origins';
import { coerceTenantId } from '@/lib/tenant/tenant-hosts';
import {
  isActivationMailBinding,
  withActivationMailBinding,
  withSponsorActivationScope,
  type ActivationBinding,
} from './auth/mail-delivery-binding';
import { closeUnsentActivation } from './auth/mail-delivery';

type SponsorScope = Parameters<typeof withSponsorActivationScope>[0];
const resetLifetimeMs = 60 * 60_000; // Better Auth's configured reset credential lifetime.

// Prepared for the sponsor outbox. The port owns authorization and checks canSend at handoff.
export async function sendSponsorActivationInvite(
  params: Pick<SponsorScope, 'account' | 'locale' | 'deliver' | 'sendBy'>
): Promise<NonNullable<SponsorScope['outcome']>> {
  const account = { ...params.account };
  const { tenantId, email, subject } = account;
  const tenant = coerceTenantId(tenantId);
  const { sendBy } = params;
  if (!tenant || tenant !== tenantId || !email || !subject || !Number.isFinite(sendBy))
    return 'unsent';
  let scope: SponsorScope | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { authOrigin } = resolveTenantEmailOrigins(tenant);
    scope = { ...params, account, authOrigin, closed: false };
    const binding = scope;
    const request = withSponsorActivationScope(binding, () =>
      requestPasswordResetOnboarding({ email, tenantId }, redirectTo => {
        const startedAt = performance.now();
        binding.sendBy = Math.min(sendBy, startedAt + resetLifetimeMs);
        binding.redirectTo = redirectTo;
        return startedAt < binding.sendBy;
      })
    );
    const expiry = new Promise<undefined>(resolve => {
      timer = setTimeout(resolve, Math.max(0, Math.ceil(binding.sendBy - performance.now())));
    });
    const callback = request
      .catch(() => {
        console.error('Sponsor activation reset request failed');
      })
      .then(() => binding.result);
    // A generic acknowledgement only proves no delivery once the callback scope is closed.
    return (
      (await Promise.race([callback, expiry])) ??
      binding.outcome ??
      (binding.result ? 'held' : 'unsent')
    );
  } catch {
    console.error('Sponsor activation reset setup failed');
    return scope?.result ? 'held' : 'unsent';
  } finally {
    if (scope) scope.closed = true;
    clearTimeout(timer);
  }
}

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
