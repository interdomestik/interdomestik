/** Each code proves that a provider did not accept this attempt. */
export const PROVEN_NOT_ACCEPTED = Object.freeze([
  'facts_unavailable',
  'render_failed',
  'transport_deadline_elapsed',
  'recipient_missing',
  'recipient_changed',
  'recipient_unverified',
  'recipient_locale_unavailable',
  'email_suppressed',
  'email_unconfigured',
  'missing_vapid',
  'transport_unavailable',
  'lease_expired',
  'smtp_pre_acceptance',
  'smtp_unreachable',
  'resend_pre_acceptance',
  'resend_rejected',
  'push_rejected',
  'subscription_gone',
] as const);

export type ProvenNotAccepted = (typeof PROVEN_NOT_ACCEPTED)[number];

const proofCodes: ReadonlySet<string> = new Set(PROVEN_NOT_ACCEPTED);

export function provesNotAccepted(code: unknown): code is ProvenNotAccepted {
  return typeof code === 'string' && proofCodes.has(code);
}
