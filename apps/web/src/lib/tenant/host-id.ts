import type { TenantId } from './tenant-host-aliases';

// No host names a tenant since the one entry door (owner, 2026-12-19). The entry host id that
// audit and telemetry records carry is therefore always absent; tenant scope comes from the session.
export function resolveEntryHostId(_host: string | null | undefined): TenantId | null {
  return null;
}

export function resolveEntryHostIdFromHeaders(
  _headers: Headers | null | undefined,
  _options: { trustForwardedHost?: boolean } = {}
): TenantId | null {
  return null;
}
