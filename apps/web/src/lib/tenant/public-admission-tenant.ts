import { evaluateDoorRequest } from './door-request';
import { coerceTenantId, type TenantId } from './tenant-hosts';

/**
 * Public intake is admitted only on this release's exact door (lib/tenant/door-request.ts): no
 * former tenant host, alias, generated or unknown host admits it (owner, 2026-12-19). The door has
 * no tenant of its own, so the configured `DEFAULT_PUBLIC_TENANT_ID` is the admission tenant; an
 * unset or invalid value refuses.
 */
export function resolvePublicAdmission(
  requestHeaders: Pick<Headers, 'get'>,
  env: Readonly<Record<string, string | undefined>> = process.env
): { kind: 'door'; tenantId: TenantId } | null {
  if (!evaluateDoorRequest(requestHeaders, env).ok) {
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
