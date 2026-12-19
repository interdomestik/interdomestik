/**
 * The one neutral entry door per release (owner, 2026-12-19). Production serves only the apex
 * `interdomestik.com`, staging only `staging.interdomestik.com`, and local/E2E only
 * `interdomestik.localhost` (CI spells it `interdomestik.127.0.0.1.nip.io`). Membership is exact:
 * no prefix, suffix, pattern, generated deployment name or request-derived value is a door.
 *
 * `www.`, the retired `ida.` hosts and the former tenant hosts are aliases: they never serve, they
 * only redirect to the door (see door-redirect.ts). No host names a tenant. This module is
 * client-safe: it reads no database or server state.
 */
import { hostedAuthEnvironmentOf, isHostedDeployment } from '../auth/deployment-hosts';

type DoorEnv = Readonly<NodeJS.Dict<string>>;

export type DoorRelease = 'production' | 'staging' | 'local';

export const DOOR_HOSTS_BY_RELEASE: Readonly<Record<DoorRelease, ReadonlySet<string>>> =
  Object.freeze({
    production: new Set(['interdomestik.com']),
    staging: new Set(['staging.interdomestik.com']),
    local: new Set(['interdomestik.localhost', 'interdomestik.127.0.0.1.nip.io']),
  });

/** The local door on the default dev port: the fallback when no door is configured. */
export const LOCAL_DOOR_DEFAULT_ORIGIN = 'http://interdomestik.localhost:3000';

const FORMER_TENANT_HOST_LABELS = ['ks', 'mk', 'al', 'pilot'] as const;

/**
 * Exact hosts that only redirect to the door: `www.`, the retired `ida.` hosts and the former tenant
 * hosts (owner, 2026-12-19). Never a door, never an admission source, never a tenant.
 */
export const DOOR_ALIAS_HOSTS: ReadonlySet<string> = new Set([
  'www.interdomestik.com',
  'ida.interdomestik.com',
  'ida.localhost',
  'ida.127.0.0.1.nip.io',
  ...FORMER_TENANT_HOST_LABELS.flatMap(label => [
    `${label}.interdomestik.com`,
    `${label}.localhost`,
    `${label}.127.0.0.1.nip.io`,
  ]),
  'ks.staging.interdomestik.com',
  'mk.staging.interdomestik.com',
]);

const AUTHORITY_PATTERN = /^([a-z\d](?:[a-z\d.-]*[a-z\d])?)(?::(\d{1,5}))?$/;

/** Lenient display normalisation only; never an admission decision (use isDoorHost). */
export function normalizeTenantHost(host: string | null | undefined): string {
  const raw = host?.split(',')[0]?.trim() ?? '';
  let authority = raw.toLowerCase();

  if (authority.startsWith('http://')) {
    authority = authority.slice('http://'.length);
  } else if (authority.startsWith('https://')) {
    authority = authority.slice('https://'.length);
  }

  const pathStart = authority.indexOf('/');
  if (pathStart >= 0) {
    authority = authority.slice(0, pathStart);
  }

  const portStart = authority.lastIndexOf(':');
  const port = authority.slice(portStart + 1);
  if (portStart >= 0 && port.length > 0 && [...port].every(char => char >= '0' && char <= '9')) {
    authority = authority.slice(0, portStart);
  }

  return authority.endsWith('.') ? authority.slice(0, -1) : authority;
}

/** An explicit production signal; client-safe, and shared with runtime-environment's releaseClass. */
export function hasPositiveProductionSignal(env: DoorEnv = process.env): boolean {
  return (
    env.VERCEL_ENV?.trim().toLowerCase() === 'production' ||
    env.VERCEL_TARGET_ENV?.trim().toLowerCase() === 'production' ||
    env.INTERDOMESTIK_PRODUCTION === '1' ||
    env.INTERDOMESTIK_DEPLOY_ENV?.trim().toLowerCase() === 'production'
  );
}

/**
 * The door release, aligned with releaseClass: a positive production signal means production; a
 * hosted deployment is staging only when every signal agrees; any other runtime is local, whose
 * door names resolve only to loopback.
 */
export function doorReleaseOf(env: DoorEnv = process.env): DoorRelease {
  if (hasPositiveProductionSignal(env)) return 'production';
  if (!isHostedDeployment(env)) return 'local';
  if (hostedAuthEnvironmentOf(env) !== 'staging') return 'production';
  const target = env.INTERDOMESTIK_DEPLOY_ENV;
  return target === undefined || target === 'staging' || target === 'preview'
    ? 'staging'
    : 'production';
}

export type HostAuthority = Readonly<{ hostname: string; port: number | null; authority: string }>;

/**
 * Strict, single parse of a Host-style value: one `hostname[:port]`, lower-cased. A comma splice,
 * scheme, path, userinfo, whitespace, trailing dot or bracketed IPv6 literal is refused (null).
 */
export function parseStrictAuthority(raw: string | null | undefined): HostAuthority | null {
  if (raw === null || raw === undefined) return null;
  const match = AUTHORITY_PATTERN.exec(raw.trim().toLowerCase());
  if (!match?.[1]) return null;
  const port = match[2] === undefined ? null : Number(match[2]);
  if (port !== null && (port < 1 || port > 65535)) return null;
  const authority = port === null ? match[1] : `${match[1]}:${port}`;
  return { hostname: match[1], port, authority };
}

/**
 * The one door predicate. The hostname must be this release's door; a hosted door takes no port;
 * a local door must equal a configured `NEUTRAL_DOOR_HOST` exactly (unconfigured, the loopback-only
 * local door names are accepted on any port).
 */
export function isDoorAuthority(
  candidate: HostAuthority,
  release: DoorRelease = doorReleaseOf(),
  env: DoorEnv = process.env
): boolean {
  if (!DOOR_HOSTS_BY_RELEASE[release].has(candidate.hostname)) return false;
  if (release !== 'local') return candidate.port === null;
  const config = readNeutralDoorConfig(env);
  if (config.kind === 'invalid') return false;
  return config.kind === 'unset' || config.authority === candidate.authority;
}

/** One strictly parsed host value against the door predicate. */
export function isDoorHost(
  host: string | null | undefined,
  release: DoorRelease = doorReleaseOf(),
  env: DoorEnv = process.env
): boolean {
  const candidate = parseStrictAuthority(host);
  return candidate !== null && isDoorAuthority(candidate, release, env);
}

/** Strict: the hostname must already be bare and lower-case; nothing is stripped. */
export function isExactDoorHostname(hostname: string, release: DoorRelease): boolean {
  return DOOR_HOSTS_BY_RELEASE[release].has(hostname);
}

/** A strictly parsed alias host (any port): it only ever redirects to the door. */
export function isDoorAliasHost(host: string | null | undefined): boolean {
  const candidate = parseStrictAuthority(host);
  return candidate !== null && DOOR_ALIAS_HOSTS.has(candidate.hostname);
}

export type NeutralDoorConfig =
  | { kind: 'unset' }
  | { kind: 'configured'; authority: string }
  | {
      kind: 'invalid';
      reason: 'legacy_name_only' | 'legacy_name_disagrees' | 'malformed' | 'not_a_door';
    };

/**
 * Reads `NEUTRAL_DOOR_HOST` (exact `host[:port]`). For one release the retired `IDA_HOST` name is
 * checked only to fail closed: set alone, or set to a different value, the configuration is
 * invalid. A configured value must name this release's door; a hosted door takes no port.
 */
export function readNeutralDoorConfig(env: DoorEnv = process.env): NeutralDoorConfig {
  const configured = env.NEUTRAL_DOOR_HOST?.trim().toLowerCase() ?? '';
  const legacy = env.IDA_HOST?.trim().toLowerCase() ?? '';
  if (legacy && !configured) return { kind: 'invalid', reason: 'legacy_name_only' };
  if (legacy && legacy !== configured) return { kind: 'invalid', reason: 'legacy_name_disagrees' };
  if (!configured) return { kind: 'unset' };

  const match = AUTHORITY_PATTERN.exec(configured);
  const port = match?.[2] === undefined ? null : Number(match[2]);
  if (!match || (port !== null && (port < 1 || port > 65535))) {
    return { kind: 'invalid', reason: 'malformed' };
  }
  const release = doorReleaseOf(env);
  if (!isExactDoorHostname(match[1] ?? '', release) || (release !== 'local' && port !== null)) {
    return { kind: 'invalid', reason: 'not_a_door' };
  }
  return { kind: 'configured', authority: configured };
}

/**
 * The door origin for this release, from configuration only: the configured local door, or the
 * hosted release's door constant. Null when the configuration is invalid or a local runtime has
 * selected no door. Never derived from a request.
 */
export function resolveDoorOrigin(env: DoorEnv = process.env): string | null {
  const config = readNeutralDoorConfig(env);
  if (config.kind === 'invalid') return null;
  const hosted = hostedDoorHost(env);
  if (hosted) return `https://${hosted}`;
  return config.kind === 'configured' ? `http://${config.authority}` : null;
}

/** A hosted release's one door host; null for a local runtime, which must configure its door. */
export function hostedDoorHost(env: DoorEnv = process.env): string | null {
  const release = doorReleaseOf(env);
  if (release === 'local') return null;
  return [...DOOR_HOSTS_BY_RELEASE[release]][0] ?? null;
}
