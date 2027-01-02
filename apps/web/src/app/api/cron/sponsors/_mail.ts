import { mailSupportAddress } from '@/lib/mail-support-address';
import { sendSponsorActivationInvite } from '@/lib/member-activation-invite';
import {
  coerceTenantId,
  preferredLocaleForTenant,
  resolveTenantAppOrigin,
} from '@/lib/tenant/tenant-hosts';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import {
  configuredEmailTransports,
  isAutomatedEmail,
  isEmailSuppressed,
  isExactEmailRecipient,
  sendEmailOutcome,
} from '@interdomestik/domain-communications/email';
import type { SponsorMailDeps } from '@interdomestik/domain-membership-billing/sponsors/mail-sender';
import { readSponsorRosterSecret } from '@interdomestik/domain-membership-billing/sponsors/roster-crypto';
import { sponsorCredentialCheck } from '@interdomestik/domain-membership-billing/sponsors/sponsor-jobs';
import { captureMessage } from '@sentry/nextjs';

// Every pilot tenant is in Central European time; term dates are shown as calendar dates there.
const DISPLAY_TIME_ZONE = 'Europe/Belgrade';
const missingRecipient = {
  ok: false,
  retryable: false,
  code: 'recipient_missing',
  detail: 'recipient_missing',
} as const;

/**
 * The tenant's dependencies for the ACQ-3b sponsor mail sender (§3.8). Returns null when the tenant
 * has no app origin of this deployment; the roster secret is required and throws when missing, so
 * no opt-out link is ever built from an empty secret.
 */
export function sponsorMailDeps(
  tenantId: string,
  authority: TenantAuthority
): SponsorMailDeps | null {
  const tenant = coerceTenantId(tenantId);
  if (!tenant) return null;
  const locale = preferredLocaleForTenant(tenant);
  return {
    secret: readSponsorRosterSecret(),
    locale,
    formatDate: (date, recipientLocale = locale) =>
      new Intl.DateTimeFormat(recipientLocale, {
        dateStyle: 'long',
        timeZone: DISPLAY_TIME_ZONE,
      }).format(date),
    appUrl: resolveTenantAppOrigin(tenant),
    supportEmail: mailSupportAddress(),
    hasCredential: sponsorCredentialCheck(authority),
    reportError: incident =>
      captureMessage('Sponsor mail incident', { tags: { operation: incident } }),
    sendMail: (to, template, handoff, activation = false) => {
      if (!isExactEmailRecipient(to)) return Promise.resolve(missingRecipient);
      const [transport] = !activation && isAutomatedEmail() ? [] : configuredEmailTransports();
      const suppressed = isEmailSuppressed(to, activation);
      if (!transport || suppressed) {
        const code = suppressed ? 'email_suppressed' : 'email_unconfigured';
        return Promise.resolve({
          ok: false,
          retryable: code === 'email_unconfigured',
          code,
          detail: code,
        });
      }
      return sendEmailOutcome(transport, to, template, {
        idempotencyKey: handoff.id,
        timeoutMs: 20_000,
        automatedCatcher: activation,
        deadlineMs: handoff.sendBy,
        deadlineNow: () => performance.now(),
        canDispatch: handoff.canSend,
      });
    },
    sendActivation: input => {
      if (input.account.tenantId !== tenant) return Promise.resolve('unsent');
      if (!isExactEmailRecipient(input.account.email)) return Promise.resolve(missingRecipient);
      if (isEmailSuppressed(input.account.email, true)) {
        return Promise.resolve({
          ok: false,
          retryable: false,
          code: 'email_suppressed',
          detail: 'email_suppressed',
        });
      }
      return sendSponsorActivationInvite(input);
    },
  };
}
