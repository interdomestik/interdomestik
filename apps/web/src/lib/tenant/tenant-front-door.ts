import { isDoorHost } from './door-host';
import {
  resolveCountryHostCompatibilityAlias,
  type CountryHostAliasLabel,
  type TenantId,
} from './tenant-host-aliases';

export { normalizeTenantHost } from './door-host';

export type TenantHostContext =
  | {
      kind: 'compatibility_alias';
      tenantId: TenantId;
      source: 'country_host_alias';
      defaultBookingTenantId: TenantId;
      hostAlias: CountryHostAliasLabel;
    }
  | { kind: 'public'; tenantId: null; source: 'front_door' }
  | { kind: 'unknown'; tenantId: null; source: 'unknown_host' };

export function resolveTenantHostContext(host: string): TenantHostContext {
  const alias = resolveCountryHostCompatibilityAlias(host);
  if (alias) {
    return {
      kind: 'compatibility_alias',
      tenantId: alias.tenantId,
      source: 'country_host_alias',
      defaultBookingTenantId: alias.defaultBookingTenantId,
      hostAlias: alias.label,
    };
  }

  // Exact door of this release only (door-host.ts): no prefix, configured or generated name.
  if (isDoorHost(host)) {
    return { kind: 'public', tenantId: null, source: 'front_door' };
  }

  return { kind: 'unknown', tenantId: null, source: 'unknown_host' };
}
