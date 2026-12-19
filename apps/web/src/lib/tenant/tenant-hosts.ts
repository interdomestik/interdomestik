import type { TenantId } from './tenant-host-aliases';
import { isHostedDeployment } from '../auth/deployment-hosts';
import { isDoorHost } from './door-host';
import type { TenantResolutionResult } from './tenant-resolution-types';

export type { TenantId } from './tenant-host-aliases';
export type { TenantResolutionResult, TenantResolutionSource } from './tenant-resolution-types';
export {
  preferredLocaleForTenant,
  type TenantLocale,
} from '@interdomestik/domain-communications/tenant-locale';

export const TENANT_COOKIE_NAME = 'tenantId';
export const TENANT_HEADER_NAME = 'x-tenant-id';

export type TenantResolutionSources = {
  host?: string | null;
  cookieTenantId?: string | null;
  headerTenantId?: string | null;
  queryTenantId?: string | null;
};

export type TenantResolutionOptions = {
  productionSensitive?: boolean;
  allowLoopbackFallback?: boolean;
};

/**
 * The tenant for public intake without a host tenant. A hosted deployment must configure it: an
 * unset or invalid value fails closed instead of silently selecting KS.
 */
export function resolveDefaultPublicTenantId(
  env: Readonly<NodeJS.Dict<string>> = process.env
): TenantId {
  const configured = coerceTenantId(env.DEFAULT_PUBLIC_TENANT_ID);
  if (configured) return configured;
  if (isHostedDeployment(env)) {
    throw new Error('DEFAULT_PUBLIC_TENANT_ID is required on a hosted deployment');
  }
  return 'tenant_ks';
}

function normalizeHost(host: string): string {
  const raw = host.split(',')[0]?.trim() ?? '';
  const withoutPort = raw.replace(/:\d+$/, '');
  return withoutPort.toLowerCase().replace(/\.$/, '');
}

function isTenantId(value: string | null | undefined): value is TenantId {
  return (
    value === 'tenant_mk' || value === 'tenant_ks' || value === 'tenant_al' || value === 'pilot-mk'
  );
}

export function coerceTenantId(value: string | null | undefined): TenantId | null {
  if (!value) return null;
  return isTenantId(value) ? value : null;
}

function isProductionLikeEnvironment(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}

function isLoopbackHost(host: string | null | undefined): boolean {
  const normalized = normalizeHost(host ?? '');
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1';
}

const publicContext = (): TenantResolutionResult => ({
  kind: 'public',
  tenantId: null,
  source: 'front_door',
});

export function resolveTenantIdFromSources(
  sources: TenantResolutionSources,
  options: TenantResolutionOptions = {}
): TenantId {
  const context = resolveTenantContextFromSources(sources, options);
  return context.kind === 'tenant' ? context.tenantId : resolveDefaultPublicTenantId();
}

export function resolveTenantContextFromSources(
  sources: TenantResolutionSources,
  options: TenantResolutionOptions = {}
): TenantResolutionResult {
  if (isDoorHost(sources.host)) return publicContext();

  const productionSensitive = options.productionSensitive ?? true;
  const isLocalLoopbackFallbackAllowed =
    options.allowLoopbackFallback === true && isLoopbackHost(sources.host);
  const allowUserControlledFallback =
    isLocalLoopbackFallbackAllowed || !(productionSensitive && isProductionLikeEnvironment());
  if (allowUserControlledFallback) {
    const cookieTenant = coerceTenantId(sources.cookieTenantId);
    if (cookieTenant) return { kind: 'tenant', tenantId: cookieTenant, source: 'cookie' };

    const headerTenant = coerceTenantId(sources.headerTenantId);
    if (headerTenant) return { kind: 'tenant', tenantId: headerTenant, source: 'header' };

    const queryTenant = coerceTenantId(sources.queryTenantId);
    if (queryTenant) return { kind: 'tenant', tenantId: queryTenant, source: 'query' };
  }

  return { kind: 'tenant', tenantId: resolveDefaultPublicTenantId(), source: 'default_public' };
}
