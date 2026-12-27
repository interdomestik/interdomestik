import type { ClaimMailLocale } from './claim-mail/types';

export type TenantLocale = ClaimMailLocale;

export function preferredLocaleForTenant(tenantId: string): TenantLocale {
  if (tenantId === 'tenant_mk' || tenantId === 'pilot-mk') return 'mk';
  return 'sq';
}
