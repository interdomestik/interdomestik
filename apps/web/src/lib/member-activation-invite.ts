import { isEmailSuppressed } from '@interdomestik/domain-communications/email';
import {
  buildTenantPasswordResetRedirectUrl,
  requestPasswordResetOnboarding,
} from '@/app/api/webhooks/paddle/paddle-onboarding';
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

// The legacy helper synchronously builds its own redirect before asking Better Auth for a reset.
const RESET_REQUEST_RESERVE_MS = 100;
const resetDeadlineElapsed = {
  ok: false,
  code: 'transport_deadline_elapsed',
  detail: 'transport_deadline_elapsed',
  retryable: false,
} as const;
const resetScopeElapsed = { ...resetDeadlineElapsed, deadlineCause: 'scope' } as const;

// Prepared for the sponsor outbox. The port owns authorization and checks canSend at handoff.
export async function sendSponsorActivationInvite(
  params: Pick<SponsorScope, 'account' | 'locale' | 'deliver' | 'sendBy'> & {
    onScopeExpiry?: () => void;
  }
): Promise<NonNullable<SponsorScope['outcome']>> {
  const { account, locale, deliver, sendBy, onScopeExpiry } = params;
  const { tenantId, email, subject } = account;
  const tenant = coerceTenantId(tenantId);
  if (!tenant || tenant !== tenantId || !email || !subject || !Number.isFinite(sendBy))
    return 'unsent';
  let scope: SponsorScope | undefined;
  let timer: ReturnType<typeof setTimeout> | number | undefined;
  try {
    const redirectTo = buildTenantPasswordResetRedirectUrl(tenant);
    const { authOrigin } = resolveTenantEmailOrigins(tenant);
    const startedAt = performance.now();
    const deadline = Math.min(sendBy, startedAt + 60 * 60_000);
    const binding: SponsorScope = {
      account: { tenantId, email, subject },
      locale,
      deliver,
      sendBy: deadline,
      authOrigin,
      redirectTo,
      closed: false,
    };
    scope = binding;
    const remaining = deadline - performance.now();
    if (remaining <= RESET_REQUEST_RESERVE_MS) {
      return remaining > 0 || deadline < sendBy ? resetScopeElapsed : resetDeadlineElapsed;
    }
    const request = withSponsorActivationScope(binding, () =>
      requestPasswordResetOnboarding({ email, tenantId })
    ).catch(() => console.error('Sponsor activation reset request failed'));
    const scopeExpired = Symbol('scope_expired');
    const expiry = new Promise<typeof scopeExpired>(resolve => {
      timer = setTimeout(
        () => resolve(scopeExpired),
        Math.max(0, Math.ceil(binding.sendBy - performance.now()))
      );
    });
    const outcome = await Promise.race([request.then(() => binding.result), expiry]);
    // A generic acknowledgement only proves no delivery once the callback scope is closed.
    if (outcome && outcome !== scopeExpired) return outcome;
    if (binding.outcome) return binding.outcome;
    if (binding.result) return 'held';
    if (outcome === scopeExpired && deadline < sendBy) onScopeExpiry?.();
    return 'unsent';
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
