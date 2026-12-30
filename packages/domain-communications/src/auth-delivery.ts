import {
  mintAuthDeliveryAuthority,
  runAuthDeliveryTransaction,
  type AuthDeliveryScope,
} from '@interdomestik/database/tenant-authority-registrar';
import { provesNotAccepted } from './delivery-codes';
import {
  configuredEmailTransports,
  sendEmailOutcome,
  type EmailTransport,
} from './email-transport';
import type { EmailTemplate } from './email/templates/types';
import { isEmailSuppressed } from './non-sending-email';
import { safeFailureCause } from './notification-deliveries/delivery-list';
import {
  authorizeDeliveryOutcome,
  hasBoundDeliveryReservation,
  readDeliveryOutcome,
  reserveDeliveryOutcome,
  updateDeliveryOutcome,
} from './notification-deliveries/outcomes';
import { resolveRecipientLocale } from './recipient-locale';
import type { RecipientLocale } from './recipient-locales';
import { preferredLocaleForTenant } from './tenant-locale';

export { renderPasswordResetEmail } from './email/templates/auth';
export { renderSignInOtpEmail } from './sign-in-otp-email';
export type { AuthDeliveryScope, RecipientLocale };

type Finish = Parameters<typeof updateDeliveryOutcome>[2];
type Reservation = Parameters<typeof authorizeDeliveryOutcome>[1];
type Lease = NonNullable<Awaited<ReturnType<typeof authorizeDeliveryOutcome>>>;
type Stored = Awaited<ReturnType<typeof readDeliveryOutcome>>;
export type AuthMailResult = 'sent' | 'suppressed' | 'failed' | 'held';

type Mail = {
  scope: AuthDeliveryScope;
  email: string;
  expiresAt: number;
  reservation?: Reservation;
};
type AuthMail = Mail & {
  localeHint?: RecipientLocale;
  render: (locale: RecipientLocale) => EmailTemplate;
};

const unknownAcceptance = { state: 'unconfirmed', causeCode: 'acceptance_unknown' } as const;
const expired = { state: 'skipped', causeCode: 'expired' } as const;
const FINISH_AND_READBACK_RESERVE_MS = 5_000;
const SIGN_IN_CODE_MIN_USABLE_LIFE_MS = 60_000;

function disposition(
  outcome: Pick<NonNullable<Stored>, 'state' | 'causeCode'> | undefined
): AuthMailResult {
  if (outcome?.state === 'sent') return 'sent';
  if (outcome?.causeCode === 'suppressed') return 'suppressed';
  if (outcome?.state === 'failed' || outcome?.state === 'skipped') return 'failed';
  return 'held';
}

function openDelivery(scope: AuthDeliveryScope) {
  const authority = mintAuthDeliveryAuthority(scope);
  const outcomeAccess = (grant: typeof authority) => ({
    finish: (finish: Finish, lease?: Lease) =>
      runAuthDeliveryTransaction(grant, scope, (tx, bound) =>
        updateDeliveryOutcome(tx, bound.id, finish, lease?.leaseToken)
      ),
    read: () =>
      runAuthDeliveryTransaction(grant, scope, (tx, bound) => readDeliveryOutcome(tx, bound.id)),
  });
  return {
    ...outcomeAccess(authority),
    expiresAtMs: authority.expiresAtMs,
    closeUnsent: (lease: Lease) =>
      finishMail(scope.kind, outcomeAccess(mintAuthDeliveryAuthority(scope)), expired, lease),
    reserve: () =>
      runAuthDeliveryTransaction(authority, scope, (tx, bound) =>
        reserveDeliveryOutcome(tx, { id: bound.id, kind: bound.kind, channel: 'email' })
      ),
    locale: (hint: RecipientLocale | undefined) =>
      scope.subject === null
        ? Promise.resolve(hint ?? preferredLocaleForTenant(scope.tenantId))
        : runAuthDeliveryTransaction(authority, scope, (tx, binding) => {
            if (binding.subject === null) throw new Error('Missing delivery subject');
            return resolveRecipientLocale(tx, binding.tenantId, binding.subject);
          }),
    authorize: (reservation: Reservation, expiresAt: number) =>
      runAuthDeliveryTransaction(authority, scope, tx =>
        authorizeDeliveryOutcome(tx, reservation, new Date(expiresAt).toISOString())
      ),
  };
}

type OutcomeAccess = Pick<ReturnType<typeof openDelivery>, 'finish' | 'read'>;

function incident(kind: AuthDeliveryScope['kind'], reason: string) {
  console.error('Auth mail delivery incident', { kind, reason });
}

async function finishMail(
  kind: AuthDeliveryScope['kind'],
  delivery: OutcomeAccess,
  finish: Finish,
  lease?: Lease
): Promise<AuthMailResult> {
  try {
    const saved = await delivery.finish(finish, lease);
    if (saved) return disposition(saved);
  } catch {
    incident(kind, 'finish_write_failed');
  }
  return readMail(kind, delivery);
}

async function readMail(kind: AuthDeliveryScope['kind'], delivery: OutcomeAccess) {
  try {
    return disposition(await delivery.read());
  } catch {
    incident(kind, 'finish_read_failed');
    return 'held';
  }
}

async function sendAuthorized(
  mail: Mail,
  template: EmailTemplate,
  transport: EmailTransport,
  timeoutMs: number
): Promise<Finish> {
  try {
    const result = await sendEmailOutcome(transport, mail.email, template, {
      idempotencyKey: mail.scope.id,
      timeoutMs,
      automatedCatcher: true,
    });
    if (result?.ok === true && result.transport === transport)
      return { state: 'sent', causeCode: null };
    if (
      result?.ok !== false ||
      typeof result.retryable !== 'boolean' ||
      !provesNotAccepted(result.code)
    ) {
      return unknownAcceptance;
    }
    if (result.code === 'email_suppressed') return { state: 'skipped', causeCode: 'suppressed' };
    const causeCode = safeFailureCause(result.code);
    return causeCode === 'transport_unavailable' || causeCode === 'provider_refused'
      ? { state: 'failed', causeCode }
      : unknownAcceptance;
  } catch {
    incident(mail.scope.kind, 'transport_outcome_unknown');
    return unknownAcceptance;
  }
}

async function prepareMail(
  mail: AuthMail,
  delivery: ReturnType<typeof openDelivery>
): Promise<Finish | { template: EmailTemplate; transport: EmailTransport }> {
  if (Date.now() >= mail.expiresAt) return expired;
  if (isEmailSuppressed(mail.email, true))
    return { state: 'skipped', causeCode: 'suppressed' } as const;
  let locale: RecipientLocale;
  try {
    locale = await delivery.locale(mail.localeHint);
  } catch {
    incident(mail.scope.kind, 'locale_unavailable');
    return { state: 'failed', causeCode: 'locale_unavailable' } as const;
  }
  try {
    const [transport] = configuredEmailTransports();
    if (!transport) return { state: 'failed', causeCode: 'transport_unavailable' } as const;
    return { template: mail.render(locale), transport };
  } catch {
    incident(mail.scope.kind, 'preparation_failed');
    return { state: 'failed', causeCode: 'preparation_failed' } as const;
  }
}

async function dispatchAuthorized(
  mail: AuthMail,
  delivery: ReturnType<typeof openDelivery>,
  prepared: { template: EmailTemplate; transport: EmailTransport },
  lease: Lease
) {
  const { scope } = mail;
  const now = Date.now();
  const authorityRemaining = delivery.expiresAtMs - now;
  const leaseRemaining = Date.parse(lease.authorizedAt) + 120_000 - now;
  const timeoutMs = Math.min(
    20_000,
    mail.expiresAt - now,
    Math.min(authorityRemaining, leaseRemaining) - FINISH_AND_READBACK_RESERVE_MS
  );
  if (timeoutMs >= 1) {
    const finish = await sendAuthorized(mail, prepared.template, prepared.transport, timeoutMs);
    return finishMail(scope.kind, delivery, finish, lease);
  }

  // No provider was called. A fresh grant can only close or read this original lease.
  if (authorityRemaining <= FINISH_AND_READBACK_RESERVE_MS) return delivery.closeUnsent(lease);
  return finishMail(scope.kind, delivery, expired, lease);
}

async function dispatchMail(
  mail: AuthMail,
  delivery: ReturnType<typeof openDelivery>,
  reservation: Reservation
): Promise<AuthMailResult> {
  const { kind } = mail.scope;
  const prepared = await prepareMail(mail, delivery);
  if ('state' in prepared) return finishMail(kind, delivery, prepared);
  let lease: Lease | undefined;
  try {
    lease = await delivery.authorize(reservation, mail.expiresAt);
  } catch {
    incident(kind, 'authorization_unconfirmed');
    return 'held';
  }
  if (!lease) {
    if (Date.now() >= mail.expiresAt) return finishMail(kind, delivery, expired);
    return readMail(kind, delivery);
  }
  return dispatchAuthorized(mail, delivery, prepared, lease);
}

export async function deliverAuthMail(input: AuthMail): Promise<AuthMailResult> {
  const scope = Object.freeze({ ...input.scope });
  // The OTP callback's expiresAt is an upper bound. Better Auth sets expiry before invoking it.
  const expiresAt =
    scope.kind === 'sign_in_code'
      ? input.expiresAt - SIGN_IN_CODE_MIN_USABLE_LIFE_MS
      : input.expiresAt;
  const mail = { ...input, scope, expiresAt };
  const delivery = openDelivery(scope);
  if (mail.reservation) {
    if (!hasBoundDeliveryReservation(mail.reservation, { ...scope, channel: 'email' })) {
      incident(scope.kind, 'reservation_binding_mismatch');
      return 'failed';
    }
    return dispatchMail(mail, delivery, mail.reservation);
  }
  try {
    const reserved = await delivery.reserve();
    if (!reserved.inserted) return disposition(reserved.outcome);
    return dispatchMail(mail, delivery, reserved.reservation);
  } catch {
    incident(scope.kind, 'reservation_failed');
    return 'failed';
  }
}

export function finishUnsentActivation(
  scope: { tenantId: string; id: string; subject: string; kind: 'activation' },
  reservation: Reservation,
  suppressed: boolean
) {
  if (!hasBoundDeliveryReservation(reservation, { ...scope, channel: 'email' })) {
    incident('activation', 'reservation_binding_mismatch');
    return Promise.resolve<AuthMailResult>('failed');
  }
  return finishMail(
    'activation',
    openDelivery(Object.freeze({ ...scope })),
    suppressed
      ? { state: 'skipped', causeCode: 'suppressed' }
      : { state: 'failed', causeCode: 'preparation_failed' }
  );
}
