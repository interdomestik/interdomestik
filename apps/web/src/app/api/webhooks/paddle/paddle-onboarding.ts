import { auth } from '@/lib/auth';
import { readSponsorActivationScope } from '@/lib/auth/mail-delivery-binding';
import { EmailLinkOriginError, resolveTenantEmailOrigins } from '@/lib/email-link-origins';
import { coerceTenantId, preferredLocaleForTenant } from '@/lib/tenant/tenant-hosts';

const resetLifetimeMs = 60 * 60_000; // Better Auth's configured reset credential lifetime.
export class SponsorResetDeadlineElapsed extends Error {}

/**
 * The reset page an emailed link returns to. It stays on this deployment: the canonical tenant
 * host only on a verified production deployment, otherwise this deployment's own auth origin or
 * an explicit tenant host it serves. An unknown tenant never borrows another tenant's host or
 * locale, and an origin that cannot be established throws before any token is minted.
 * `paddle-onboarding.trust.test.ts` pins that Better Auth trusts every URL this returns.
 */
export function buildTenantPasswordResetRedirectUrl(tenantId: string): string {
  const tenant = coerceTenantId(tenantId);
  if (!tenant) throw new EmailLinkOriginError('unknown_tenant');
  const { appOrigin } = resolveTenantEmailOrigins(tenant);
  const locale = preferredLocaleForTenant(tenant);
  const redirectTo = new URL(`/${locale}/reset-password`, appOrigin).toString();
  const sponsor = readSponsorActivationScope();
  if (sponsor?.account.tenantId === tenantId && sponsor.redirectTo === undefined) {
    // The redirect is the last argument value evaluated before Better Auth issues the reset.
    const startedAt = performance.now();
    sponsor.sendBy = Math.min(sponsor.sendBy, startedAt + resetLifetimeMs);
    sponsor.redirectTo = redirectTo;
    if (startedAt >= sponsor.sendBy) throw new SponsorResetDeadlineElapsed();
  }
  return redirectTo;
}

export async function requestPasswordResetOnboarding(params: {
  email: string;
  tenantId: string;
}): Promise<void> {
  await auth.api.requestPasswordReset({
    body: {
      email: params.email,
      redirectTo: buildTenantPasswordResetRedirectUrl(params.tenantId),
    },
  });
}
