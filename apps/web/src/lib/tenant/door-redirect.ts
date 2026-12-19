/**
 * Alias -> door redirect (owner, 2026-12-19). A GET or HEAD request whose direct Host is exactly a
 * door alias (`www.` or a retired `ida.` host) gets a 308 to the same path and query on the
 * configured door, without `default_booking_tenant_id`. Other methods are refused without effect.
 * The target comes only from configuration, never from Host or X-Forwarded-Host.
 */
import { isDoorAliasHost, parseStrictAuthority, resolveDoorOrigin } from './door-host';

type DoorRedirectEnv = Readonly<NodeJS.Dict<string>>;

export const DOOR_ALIAS_DROPPED_QUERY_KEY = 'default_booking_tenant_id';

export type DoorAliasRedirectRequest = Readonly<{
  url: URL;
  method: string;
  host: string | null;
  forwardedHost: string | null;
}>;

export type DoorAliasRedirectDecision =
  | { kind: 'not_alias' }
  | { kind: 'redirect'; location: URL; status: 308 }
  | { kind: 'refuse'; status: 405 | 421 };

const REDIRECT_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD']);

function buildDoorLocation(origin: string, url: URL): URL {
  const location = new URL(origin);
  // Assigning the path keeps `//host` and similar shapes on the door as a path.
  location.pathname = url.pathname;
  location.search = url.search;
  if (location.searchParams.has(DOOR_ALIAS_DROPPED_QUERY_KEY)) {
    location.searchParams.delete(DOOR_ALIAS_DROPPED_QUERY_KEY);
  }
  return location;
}

export function resolveDoorAliasRedirect(
  request: DoorAliasRedirectRequest,
  env: DoorRedirectEnv = process.env
): DoorAliasRedirectDecision {
  if (!isDoorAliasHost(request.host)) return { kind: 'not_alias' };

  // Same X-Forwarded-Host rule as door-request.ts: trusted only when it equals Host exactly.
  const forwarded = request.forwardedHost;
  if (
    forwarded !== null &&
    parseStrictAuthority(forwarded)?.authority !== parseStrictAuthority(request.host)?.authority
  ) {
    return { kind: 'refuse', status: 421 };
  }

  const origin = resolveDoorOrigin(env);
  if (!origin) return { kind: 'refuse', status: 421 };
  if (!REDIRECT_METHODS.has(request.method.toUpperCase())) return { kind: 'refuse', status: 405 };

  return { kind: 'redirect', location: buildDoorLocation(origin, request.url), status: 308 };
}
