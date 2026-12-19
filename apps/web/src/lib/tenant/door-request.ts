/**
 * The one door check for a request (owner, 2026-12-19). Every entry boundary — password sign-in,
 * OTP, sign-up/onboarding, public intake, admin claim detail — admits a request only when it
 * passes here; every other host is refused, with no tenant fallback.
 *
 * X-Forwarded-Host rule: the platform (Vercel) sets it equal to Host. It is therefore trusted only
 * when it parses strictly and equals Host exactly; any disagreement, splice or empty value refuses.
 * It is never used in place of Host.
 */
import {
  doorReleaseOf,
  isDoorAuthority,
  parseStrictAuthority,
  readNeutralDoorConfig,
} from './door-host';

type DoorEnv = Readonly<NodeJS.Dict<string>>;

export type DoorRequestRefusal =
  'misconfigured' | 'malformed_host' | 'forwarded_mismatch' | 'not_door';

export type DoorRequestDecision =
  { ok: true; authority: string } | { ok: false; reason: DoorRequestRefusal };

export function evaluateDoorRequest(
  headers: Pick<Headers, 'get'>,
  env: DoorEnv = process.env
): DoorRequestDecision {
  if (readNeutralDoorConfig(env).kind === 'invalid') return { ok: false, reason: 'misconfigured' };
  const direct = parseStrictAuthority(headers.get('host'));
  if (!direct) return { ok: false, reason: 'malformed_host' };
  const forwarded = headers.get('x-forwarded-host');
  if (forwarded !== null && parseStrictAuthority(forwarded)?.authority !== direct.authority) {
    return { ok: false, reason: 'forwarded_mismatch' };
  }
  return isDoorAuthority(direct, doorReleaseOf(env), env)
    ? { ok: true, authority: direct.authority }
    : { ok: false, reason: 'not_door' };
}

export function isDoorRequest(headers: Pick<Headers, 'get'>, env: DoorEnv = process.env): boolean {
  return evaluateDoorRequest(headers, env).ok;
}

/**
 * A hosted release serves only its door: every other host (aliases, generated deployment names,
 * a door Host with a disagreeing X-Forwarded-Host) is refused with 421. Local releases never are.
 */
export function isRefusedHostedRequest(
  headers: Pick<Headers, 'get'>,
  env: DoorEnv = process.env
): boolean {
  return doorReleaseOf(env) !== 'local' && !isDoorRequest(headers, env);
}

/** The door configuration is unusable (IDA_HOST alone or disagreeing, or a bad value). */
export function isDoorMisconfigured(env: DoorEnv = process.env): boolean {
  return readNeutralDoorConfig(env).kind === 'invalid';
}
