import { hostedAuthOrigin, isHostedDeployment } from '@/lib/auth/deployment-hosts';
import { DOOR_ALIAS_HOSTS, DOOR_HOSTS_BY_RELEASE, isDoorHost } from '@/lib/tenant/door-host';
import type { TenantId } from '@/lib/tenant/tenant-host-aliases';
import { isLocalTenantAppHost } from '@/lib/tenant/tenant-local-hosts';

/**
 * Origins for links the server puts in email: `authOrigin` serves Better Auth (the token half of a
 * reset link) and `appOrigin` is where the member lands. Both must belong to the deployment that
 * issues the link, so a staging or E2E token never points at a production host. Tenant routing is
 * untouched: this only chooses where an emailed link returns.
 */
export type TenantEmailOrigins = Readonly<{ authOrigin: string; appOrigin: string }>;

export type EmailLinkOriginFailure =
  | 'unknown_tenant'
  | 'missing_auth_origin'
  | 'invalid_auth_origin'
  | 'production_origin_outside_production';

export class EmailLinkOriginError extends Error {
  readonly reason: EmailLinkOriginFailure;

  constructor(reason: EmailLinkOriginFailure) {
    super(`Email link origin unavailable: ${reason}`);
    this.name = 'EmailLinkOriginError';
    this.reason = reason;
  }
}

// Production names a non-production deployment must never issue links to: the door, its aliases
// (www., ida. and the former tenant hosts) and the retired `app.` name. Only the door is ever a
// link origin.
const PRODUCTION_FRONT_DOOR_HOSTS: readonly string[] = [
  ...DOOR_HOSTS_BY_RELEASE.production,
  ...[...DOOR_ALIAS_HOSTS].filter(host => host.endsWith('.interdomestik.com')),
  'app.interdomestik.com',
];
// Mirrors getAuthBaseURL(); used only by a verified production deployment.
const PRODUCTION_AUTH_FALLBACK = 'https://interdomestik.com';
const AUTH_BASE_PATHS = new Set(['/', '/api/auth', '/api/auth/']);
const HOST_PATTERN = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?$/u;

/**
 * Deployment identity, not build mode: preview and E2E servers also run NODE_ENV=production.
 * Missing or conflicting signals never mean production.
 */
export function isProductionEmailDeployment(): boolean {
  const vercelEnv = process.env.VERCEL_ENV?.trim();
  const targetEnv = process.env.VERCEL_TARGET_ENV?.trim();
  if (vercelEnv || targetEnv) {
    return vercelEnv === 'production' && (!targetEnv || targetEnv === 'production');
  }
  return process.env.INTERDOMESTIK_DEPLOY_ENV?.trim() === 'production';
}

const PRODUCTION_HOSTS: ReadonlySet<string> = new Set(PRODUCTION_FRONT_DOOR_HOSTS);

function parseOrigin(raw: string, allowedPaths: ReadonlySet<string>): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  if (!allowedPaths.has(url.pathname) || !HOST_PATTERN.test(url.host)) return null;
  if (url.protocol === 'https:') return url.origin;
  return url.protocol === 'http:' && isLocalTenantAppHost(url.hostname) ? url.origin : null;
}

function resolveAuthOrigin(production: boolean): string {
  // A hosted deployment issues links only from its own environment's exact hosts (SEC-11).
  if (isHostedDeployment()) return hostedAuthOrigin();
  const raw =
    process.env.BETTER_AUTH_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    (production ? PRODUCTION_AUTH_FALLBACK : '');
  if (!raw) throw new EmailLinkOriginError('missing_auth_origin');
  const origin = parseOrigin(raw, AUTH_BASE_PATHS);
  if (!origin) throw new EmailLinkOriginError('invalid_auth_origin');
  const url = new URL(origin);
  if (!production && PRODUCTION_HOSTS.has(url.hostname)) {
    throw new EmailLinkOriginError('production_origin_outside_production');
  }
  // Production links leave only from the production door, never an alias such as `www.`.
  if (production && !isDoorHost(url.host, 'production')) {
    throw new EmailLinkOriginError('invalid_auth_origin');
  }
  return origin;
}

/**
 * Every deployment, production included, returns every tenant's members to its own auth origin:
 * one door, no tenant host (owner, 2026-12-19; SEC-11). Throws a content-free EmailLinkOriginError
 * instead of guessing.
 */
export function resolveTenantEmailOrigins(_tenantId: TenantId): TenantEmailOrigins {
  const authOrigin = resolveAuthOrigin(isProductionEmailDeployment());
  return Object.freeze({ authOrigin, appOrigin: authOrigin });
}
