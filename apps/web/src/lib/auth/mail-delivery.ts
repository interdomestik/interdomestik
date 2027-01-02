import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import {
  deliverAuthMail,
  finishUnsentActivation,
  renderPasswordResetEmail,
  renderSignInOtpEmail,
  type RecipientLocale,
} from '@interdomestik/domain-communications/auth-delivery';
import { getTrustedOrigins } from './utils';
import type {
  ActivationBinding,
  MailAccount,
  readSponsorActivationScope,
  readSignInMailBinding,
} from './mail-delivery-binding';
import { readOtpIssuanceStart, SIGN_IN_CODE_TTL_MS } from './otp-issuance-clock';

export function authMailId(
  tenantId: string,
  kind: 'password_reset' | 'activation',
  event: string,
  subject: string
) {
  const digest = createHash('sha256')
    .update(JSON.stringify(['auth-mail/v1', tenantId, kind, event, subject]))
    .digest('hex');
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-8${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

function resetLinkForLocale(resetUrl: string, locale: RecipientLocale): string {
  const link = new URL(resetUrl);
  if ((link.protocol !== 'https:' && link.protocol !== 'http:') || link.username || link.password) {
    throw new Error('Invalid reset link origin');
  }
  const callback = link.searchParams.get('callbackURL');
  if (!callback) return resetUrl;
  const target = new URL(callback, link.origin);
  const relative = callback.startsWith('/') && !callback.startsWith('//');
  if (
    target.username ||
    target.password ||
    (target.origin !== link.origin && !getTrustedOrigins()?.includes(target.origin))
  ) {
    throw new Error('Untrusted reset page origin');
  }
  if (!/^\/(sq|en|sr|mk|de)\/reset-password$/u.test(target.pathname)) return resetUrl;
  target.pathname = `/${locale}/reset-password`;
  link.searchParams.set(
    'callbackURL',
    relative ? `${target.pathname}${target.search}${target.hash}` : target.href
  );
  return link.href;
}

type SponsorScope = NonNullable<ReturnType<typeof readSponsorActivationScope>>;

export function sendSponsorActivationMail(
  scope: SponsorScope,
  resetUrl: string
): NonNullable<SponsorScope['outcome']> | ReturnType<SponsorScope['deliver']> {
  const canSend = () => !scope.closed && performance.now() < scope.sendBy;
  if (!canSend() || !scope.redirectTo) return 'unsent';
  const link = URL.parse(resetUrl);
  const redirect = link?.searchParams.get('callbackURL');
  if (link?.origin !== scope.authOrigin || !redirect) return 'unsent';
  if (
    link.username ||
    link.password ||
    URL.parse(redirect, link.origin)?.href !== scope.redirectTo
  ) {
    return 'unsent';
  }
  let mail: ReturnType<typeof renderPasswordResetEmail>;
  try {
    mail = renderPasswordResetEmail({
      resetUrl: resetLinkForLocale(resetUrl, scope.locale),
      locale: scope.locale,
    });
  } catch {
    console.error('Sponsor activation mail render failed');
    if (!canSend()) return 'unsent';
    return { ok: false, code: 'render_failed', detail: 'render_failed', retryable: true };
  }
  if (!canSend()) return 'unsent';
  return scope.deliver({ ...mail, to: scope.account.email, sendBy: scope.sendBy, canSend });
}

export function sendBoundResetMail(
  account: MailAccount,
  event: string,
  resetUrl: string,
  expiresAt: number
) {
  const { tenantId, subject, email } = account;
  return deliverAuthMail({
    scope: {
      tenantId,
      subject,
      kind: 'password_reset',
      id: authMailId(tenantId, 'password_reset', event, subject),
    },
    email,
    expiresAt,
    render: locale =>
      renderPasswordResetEmail({ resetUrl: resetLinkForLocale(resetUrl, locale), locale }),
  });
}

export function sendBoundActivationMail(
  binding: ActivationBinding,
  resetUrl: string,
  expiresAt: number
) {
  const { tenantId, subject, id, email, reservation } = binding;
  return deliverAuthMail({
    scope: { tenantId, subject, id, kind: 'activation' },
    email,
    expiresAt,
    reservation,
    render: locale =>
      renderPasswordResetEmail({ resetUrl: resetLinkForLocale(resetUrl, locale), locale }),
  });
}

export function closeUnsentActivation(binding: ActivationBinding, suppressed: boolean) {
  const { tenantId, subject, id, reservation } = binding;
  return finishUnsentActivation(
    { tenantId, subject, id, kind: 'activation' },
    reservation,
    suppressed
  );
}

type OtpBinding = NonNullable<ReturnType<typeof readSignInMailBinding>>;
const otpIssuances = new WeakMap<OtpBinding, string>();

export function boundOtpTask(
  binding: OtpBinding,
  email: string,
  otp: string,
  locale: string | null | undefined,
  expiresAt: number
) {
  return async () => {
    if (binding.email !== email) {
      console.error('Auth mail delivery incident', {
        kind: 'sign_in_code',
        reason: 'binding_mismatch',
      });
      return 'failed';
    }
    const startedAt = readOtpIssuanceStart();
    if (startedAt === undefined) {
      console.error('Auth mail delivery incident', {
        kind: 'sign_in_code',
        reason: 'issuance_start_missing',
      });
      return 'failed';
    }
    // Better Auth sets its expiry inside the handler, before it invokes the callback.
    const deadline = Math.min(expiresAt, startedAt + SIGN_IN_CODE_TTL_MS);
    const id = otpIssuances.get(binding) ?? randomUUID();
    otpIssuances.set(binding, id);
    const localeHint =
      locale === 'sq' || locale === 'en' || locale === 'sr' || locale === 'mk' || locale === 'de'
        ? locale
        : undefined;
    return deliverAuthMail({
      scope: { tenantId: binding.tenantId, subject: binding.subject, id, kind: 'sign_in_code' },
      email,
      expiresAt: deadline,
      localeHint,
      render: saved => renderSignInOtpEmail(otp, saved),
    });
  };
}
