import { parseOnboardingSelector } from '@/lib/auth/onboarding-authority';
import {
  hostedDoorHost,
  parseStrictAuthority,
  readNeutralDoorConfig,
} from '@/lib/tenant/door-host';
import { isDoorRequest } from '@/lib/tenant/door-request';

export type NeutralOtpKind = 'send' | 'verify';

const SEND_PATH = '/api/auth/email-otp/send-verification-otp';
const VERIFY_PATH = '/api/auth/sign-in/email-otp';

function record(body: unknown): Record<string, unknown> | null {
  return body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null;
}

export function neutralOtpPathKind(url: string): NeutralOtpKind | null {
  if (!URL.canParse(url)) return null;
  const pathname = new URL(url).pathname;
  if (pathname === VERIFY_PATH) return 'verify';
  return pathname === SEND_PATH ? 'send' : null;
}

export function classifyNeutralOtpRequest(url: string, body: unknown): NeutralOtpKind | null {
  const kind = neutralOtpPathKind(url);
  return kind === 'send' && record(body)?.type !== 'sign-in' ? null : kind;
}

// Only this release's exact door (lib/tenant/door-request.ts): one strict predicate for every
// entry boundary.
export function evaluateNeutralOtpHost(headers: Headers): boolean {
  return isDoorRequest(headers);
}

/**
 * The OTP host handed to pages and client components: the configured `NEUTRAL_DOOR_HOST` when it
 * passes the host check, or a hosted release's door. Null when unset locally or invalid.
 */
export function resolveConfiguredNeutralOtpHost(): string | null {
  const config = readNeutralDoorConfig();
  if (config.kind === 'invalid') return null;
  const authority = config.kind === 'configured' ? config.authority : hostedDoorHost();
  return authority && evaluateNeutralOtpHost(new Headers({ host: authority })) ? authority : null;
}

export function evaluateNeutralOtpOrigin(request: Request): boolean {
  const rawOrigin = request.headers.get('origin')?.trim();
  if (!rawOrigin || rawOrigin === 'null') return false;
  try {
    const origin = new URL(rawOrigin);
    const requestUrl = new URL(request.url);
    const direct = parseStrictAuthority(request.headers.get('host'));
    const rawForwardedProto = request.headers.get('x-forwarded-proto')?.trim().toLowerCase();
    if (rawForwardedProto && rawForwardedProto !== 'http' && rawForwardedProto !== 'https') {
      return false;
    }
    const publicProtocol = rawForwardedProto ? `${rawForwardedProto}:` : requestUrl.protocol;
    // Next's standalone server can expose its loopback bind authority in request.url while the
    // browser correctly targets the validated public Host and a TLS-terminating proxy reports the
    // public scheme. Compare those public values so an internal bind address cannot disable the
    // browser-origin guard. Ambiguous forwarded-proto chains fail closed above.
    if (origin.host !== direct?.authority || origin.protocol !== publicProtocol) {
      return false;
    }
  } catch {
    return false;
  }
  const fetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  return !fetchSite || fetchSite === 'same-origin';
}

export function extractNeutralOtpEmail(body: unknown): string | null {
  const email = record(body)?.email;
  if (typeof email !== 'string') return null;
  const normalized = email.trim().toLowerCase();
  return normalized || null;
}

export function hasValidNeutralVerifyHints(body: unknown, defaultTenantId: string): boolean {
  const parsed = parseOnboardingSelector(body);
  return (
    parsed.kind === 'valid' &&
    parsed.selector.tenant === defaultTenantId &&
    parsed.selector.mode === 'deferred'
  );
}

export function otpUnavailable(status = 400): Response {
  return Response.json({ code: 'OTP_UNAVAILABLE', message: 'Unable to verify' }, { status });
}
