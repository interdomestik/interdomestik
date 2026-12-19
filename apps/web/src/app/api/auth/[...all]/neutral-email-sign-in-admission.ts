/**
 * Route-local admission for the neutral single password-login entry.
 *
 * Admission is an exact host-identity decision only: the direct host must be this release's door
 * (door-host.ts). Production admits exactly `interdomestik.com`; no `www.`, `app.`, retired `ida.`,
 * generated deployment name or configured value is admitted. Admission never derives a tenant,
 * never admits country/pilot compatibility aliases and never derives an allowed host from the
 * incoming request. Credential, origin and session verification stay with the auth provider.
 *
 * The decision is three-state on purpose. A request that merely *looks* like the neutral entry
 * (a door of any release or a door alias) but fails exact admission is reported as a rejected
 * candidate so the caller can fail closed, instead of falling through to the legacy host resolver
 * and authenticating on a matching tenant cookie. Hosts that are not neutral candidates at all
 * (country aliases, loopback, unrelated unknown hosts) keep their established behaviour.
 */
import {
  doorReleaseOf,
  isAnyReleaseDoorHost,
  isDoorAliasHost,
  isExactDoorHostname,
  type DoorRelease,
} from '@/lib/tenant/door-host';
import { resolveCountryHostCompatibilityAlias } from '@/lib/tenant/tenant-host-aliases';

type HostAuthority = { hostname: string; port: number | null; authority: string };

// Retired neutral names that must keep failing closed rather than fall through to tenant routing.
const RETIRED_NEUTRAL_HOSTNAMES: ReadonlySet<string> = new Set([
  'app.interdomestik.com',
  'interdomestik-web.vercel.app',
]);

function parseHostAuthority(raw: string | null | undefined): HostAuthority | null {
  const value = raw?.trim();
  if (!value || /[,/@\\?#\s]/.test(value) || value.includes('://')) return null;

  const match = /^([a-z\d](?:[a-z\d.-]*[a-z\d])?\.?)(?::(\d{1,5}))?$/i.exec(value);
  if (!match) return null;

  const hostname = match[1]!.toLowerCase().replace(/\.$/, '');
  const port = match[2] ? Number(match[2]) : null;
  if (!hostname || (port !== null && (port < 1 || port > 65535))) return null;

  return { hostname, port, authority: port === null ? hostname : `${hostname}:${port}` };
}

// Hosted doors take no port; the local door names resolve only to loopback, so any port is free.
function isAdmittedNeutralAuthority(direct: HostAuthority, release: DoorRelease): boolean {
  if (!isExactDoorHostname(direct.hostname, release)) return false;
  return release === 'local' || direct.port === null;
}

function isCompatibilityAliasHost(host: string): boolean {
  return resolveCountryHostCompatibilityAlias(host) !== null;
}

function isExactNeutralEntryRequest(
  rawDirect: string | null,
  rawForwarded: string | null,
  release: DoorRelease
): boolean {
  const direct = parseHostAuthority(rawDirect);
  if (!direct) return false;

  // A country/pilot compatibility alias keeps its own tenant contract.
  if (isCompatibilityAliasHost(direct.authority)) return false;
  if (!isAdmittedNeutralAuthority(direct, release)) return false;

  if (rawForwarded === null) return true;

  return parseHostAuthority(rawForwarded)?.authority === direct.authority;
}

/**
 * Lenient hostname used only to recognize a *candidate* for the neutral entry. It deliberately
 * accepts the shapes exact admission rejects — comma splices, scheme/userinfo/path noise and any
 * port — so those requests can fail closed instead of falling through to the loose legacy host
 * resolver. It never admits anything on its own.
 */
function lenientNeutralHostname(raw: string | null | undefined): string {
  const first = raw?.split(',')[0]?.trim() ?? '';
  const withoutScheme = first.replace(/^[a-z][a-z\d+.-]*:\/\//i, '');
  const withoutUserInfo = withoutScheme.slice(withoutScheme.lastIndexOf('@') + 1);
  const authority = withoutUserInfo.split(/[/\\?#]/)[0] ?? '';
  return authority.replace(/:\d*$/, '').trim().toLowerCase().replace(/\.$/, '');
}

function isNeutralEntryCandidateHostname(hostname: string): boolean {
  if (!hostname) return false;
  if (isCompatibilityAliasHost(hostname)) return false;

  return (
    isAnyReleaseDoorHost(hostname) ||
    isDoorAliasHost(hostname) ||
    RETIRED_NEUTRAL_HOSTNAMES.has(hostname)
  );
}

export type NeutralSignInHostDecision =
  'admitted' | 'rejected_neutral_candidate' | 'not_a_neutral_candidate';

/**
 * Classifies a sign-in request against the neutral entry.
 *
 * `admitted` requires this release's exact door whose direct `Host` and any `x-forwarded-host`
 * agree unambiguously; a missing direct host is never admitted. Any other recognizable neutral
 * candidate — another release's door, a door alias (`www.`, `ida.`), a retired neutral name, a
 * door carrying a comma splice, an added hosted port, a disagreeing forwarded host or a
 * forwarded-only neutral claim — is a rejected candidate that the caller must terminate.
 */
export function resolveNeutralEmailSignInHost(
  headers: Headers,
  release: DoorRelease = doorReleaseOf()
): NeutralSignInHostDecision {
  const rawDirect = headers.get('host');
  const rawForwarded = headers.get('x-forwarded-host');

  // An alias direct host owns the request outright, so a forwarded neutral claim cannot turn it
  // into a neutral candidate.
  const directHostname = lenientNeutralHostname(rawDirect);
  if (directHostname && isCompatibilityAliasHost(directHostname)) {
    return 'not_a_neutral_candidate';
  }

  const isCandidate =
    isNeutralEntryCandidateHostname(directHostname) ||
    isNeutralEntryCandidateHostname(lenientNeutralHostname(rawForwarded));
  if (!isCandidate) return 'not_a_neutral_candidate';

  return isExactNeutralEntryRequest(rawDirect, rawForwarded, release)
    ? 'admitted'
    : 'rejected_neutral_candidate';
}
