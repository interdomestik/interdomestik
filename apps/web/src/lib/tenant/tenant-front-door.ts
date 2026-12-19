import { isDoorHost } from './door-host';

export { normalizeTenantHost } from './door-host';

// No host names a tenant (owner, 2026-12-19): a host is the door of this release or unknown.
export type TenantHostContext =
  | { kind: 'public'; tenantId: null; source: 'front_door' }
  | { kind: 'unknown'; tenantId: null; source: 'unknown_host' };

export function resolveTenantHostContext(host: string): TenantHostContext {
  // Exact door of this release only (door-host.ts): no prefix, configured or generated name.
  if (isDoorHost(host)) {
    return { kind: 'public', tenantId: null, source: 'front_door' };
  }

  return { kind: 'unknown', tenantId: null, source: 'unknown_host' };
}
