import { evaluateDoorRequest } from '@/lib/tenant/door-request';
import { coerceTenantId, TENANT_HEADER_NAME, type TenantId } from '@/lib/tenant/tenant-hosts';

import { recordValue } from './authority-fields';

export type OnboardingMode = 'resolved' | 'deferred';
export type OnboardingSelector = { tenant: TenantId; mode: OnboardingMode };
export type OnboardingIntent = OnboardingSelector & {
  version: 1;
  host: string;
  issuedAt: number;
};
export type OnboardingFailure =
  | 'missing_selector'
  | 'malformed_selector'
  | 'host_conflict'
  | 'tenant_mismatch'
  | 'forbidden_mode'
  | 'unknown_host';
export type OnboardingResolution =
  | { ok: true; intent: OnboardingIntent }
  | { ok: false; reason: OnboardingFailure; resolvedTenantId: TenantId | null };
type SelectorCandidate = { present: boolean; value?: unknown; conflict?: boolean };

const MAX_INTENT_AGE_MS = 10 * 60 * 1000;
const FUTURE_SKEW_MS = 30 * 1000;

function sortedKeys(value: Record<string, unknown>): string {
  return Object.keys(value)
    .sort((a, b) => a.localeCompare(b))
    .join(',');
}

function selectorCandidate(body: unknown): SelectorCandidate {
  const root = recordValue(body);
  if (!root) return { present: false };
  const direct = Object.hasOwn(root, 'onboarding');
  const additional = recordValue(root.additionalData);
  const nested = Boolean(additional && Object.hasOwn(additional, 'onboarding'));
  if (direct && nested) return { present: true, conflict: true };
  if (direct) return { present: true, value: root.onboarding };
  return nested ? { present: true, value: additional?.onboarding } : { present: false };
}

export function parseOnboardingSelector(
  body: unknown
): { kind: 'absent' } | { kind: 'invalid' } | { kind: 'valid'; selector: OnboardingSelector } {
  const candidate = selectorCandidate(body);
  if (!candidate.present) return { kind: 'absent' };
  const value = recordValue(candidate.value);
  if (candidate.conflict || !value) return { kind: 'invalid' };
  if (sortedKeys(value) !== 'mode,tenant') return { kind: 'invalid' };
  const tenant = typeof value.tenant === 'string' ? coerceTenantId(value.tenant.trim()) : null;
  const mode = value.mode;
  if (!tenant || (mode !== 'resolved' && mode !== 'deferred')) return { kind: 'invalid' };
  return { kind: 'valid', selector: { tenant, mode } };
}

export function resolveOnboardingAuthority(args: {
  headers: Headers;
  body: unknown;
  now?: number;
}): OnboardingResolution {
  const parsed = parseOnboardingSelector(args.body);
  if (parsed.kind !== 'valid') {
    return {
      ok: false,
      reason: parsed.kind === 'absent' ? 'missing_selector' : 'malformed_selector',
      resolvedTenantId: null,
    };
  }
  // Only the release's exact door (one strict predicate); a disagreeing forwarded host is a
  // conflict, every other host is unknown. No host names a tenant (owner, 2026-12-19).
  const door = evaluateDoorRequest(args.headers);
  if (!door.ok) {
    const reason = door.reason === 'forwarded_mismatch' ? 'host_conflict' : 'unknown_host';
    return { ok: false, reason, resolvedTenantId: null };
  }
  // On the door the tenant is the user's explicit choice, always deferred to revalidation.
  if (parsed.selector.mode !== 'deferred')
    return { ok: false, reason: 'forbidden_mode', resolvedTenantId: null };
  // An untrusted header may only refuse, never stand as a resolved tenant.
  const headerTenant = coerceTenantId(args.headers.get(TENANT_HEADER_NAME));
  if (headerTenant && headerTenant !== parsed.selector.tenant) {
    return { ok: false, reason: 'tenant_mismatch', resolvedTenantId: null };
  }
  return {
    ok: true,
    intent: {
      version: 1,
      ...parsed.selector,
      host: door.authority,
      issuedAt: args.now ?? Date.now(),
    },
  };
}

export function revalidateOnboardingIntent(
  value: unknown,
  headers: Headers,
  now = Date.now()
): OnboardingIntent | null {
  const intent = recordValue(value);
  if (!intent || sortedKeys(intent) !== 'host,issuedAt,mode,tenant,version') return null;
  if (
    intent.version !== 1 ||
    typeof intent.host !== 'string' ||
    typeof intent.issuedAt !== 'number'
  )
    return null;
  if (intent.issuedAt > now + FUTURE_SKEW_MS || now - intent.issuedAt > MAX_INTENT_AGE_MS)
    return null;
  const resolved = resolveOnboardingAuthority({
    headers,
    body: { onboarding: { tenant: intent.tenant, mode: intent.mode } },
    now: intent.issuedAt,
  });
  if (!resolved.ok || resolved.intent.host !== intent.host) return null;
  return resolved.intent;
}
