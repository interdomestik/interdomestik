import { releaseClass } from '@/lib/runtime-environment';
import { isExactDoorHostname, type DoorRelease } from './door-host';
import { coerceTenantId, type TenantId } from './tenant-hosts';

export function resolvePublicAdmission(
  requestHeaders: Pick<Headers, 'get'>,
  env: Readonly<Record<string, string | undefined>> = process.env
): { kind: 'door'; tenantId: TenantId } | null {
  const authority = requestHeaders.get('host')?.toLowerCase();
  if (!authority) {
    return null;
  }

  const forwarded = requestHeaders.get('x-forwarded-host');
  if (forwarded !== null && forwarded.toLowerCase() !== authority) {
    return null;
  }

  // Strip only a port. The exact door match rejects URLs, suffixes and combined headers.
  const host = authority.replace(/:\d+$/, '');
  // Exactly this release's door: no former tenant host admits public intake (owner, 2026-12-19).
  const release = releaseClass(env);
  let doorRelease: DoorRelease = 'local';
  if (release === 'production' || release === 'staging') doorRelease = release;
  if (!isExactDoorHostname(host, doorRelease)) {
    return null;
  }
  const tenantId = coerceTenantId(env.DEFAULT_PUBLIC_TENANT_ID);
  return tenantId ? { kind: 'door', tenantId } : null;
}

export function resolvePublicAdmissionTenant(
  requestHeaders: Pick<Headers, 'get'>,
  env: Readonly<Record<string, string | undefined>> = process.env
): TenantId | null {
  return resolvePublicAdmission(requestHeaders, env)?.tenantId ?? null;
}
