import { LOCALES, type AppLocale } from '@/i18n/locales';

import type { SelfServePlanId } from '@/components/pricing/pricing-table/types';
import { doorReleaseOf, readNeutralDoorConfig, resolveDoorOrigin } from '@/lib/tenant/door-host';

type PricingEntryEnv = Readonly<Record<string, string | undefined>>;

type PricingSearchParams = Record<string, string | string[] | undefined> | undefined;

const PRODUCTION_DOOR_ORIGIN = 'https://interdomestik.com';
const LOCAL_DOOR_ORIGIN = 'http://interdomestik.localhost';
const SELF_SERVE_PLANS = new Set<SelfServePlanId>(['standard', 'family']);

function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '127.0.0.1' ||
    /(^|\.)127\.0\.0\.1\.nip\.io$/.test(hostname)
  );
}

function localDoorOrigin(appUrl?: string): string | null {
  if (!appUrl) return null;
  try {
    const app = new URL(appUrl);
    if (app.protocol !== 'http:' || !isLoopbackHost(app.hostname)) return null;
    const port = app.port ? `:${app.port}` : '';
    return `http://interdomestik.localhost${port}`;
  } catch {
    return null;
  }
}

/** The pricing page on the door: configured or release door, never a request-derived host. */
export function buildNeutralPricingEntryUrl(
  locale: string,
  env: PricingEntryEnv = process.env
): string {
  if (!LOCALES.includes(locale as AppLocale)) throw new Error('invalid_pricing_locale');
  if (readNeutralDoorConfig(env).kind === 'invalid') throw new Error('invalid_door_host');
  // A local runtime never falls back to the production door.
  const fallback = doorReleaseOf(env) === 'local' ? LOCAL_DOOR_ORIGIN : PRODUCTION_DOOR_ORIGIN;
  const origin = resolveDoorOrigin(env) ?? localDoorOrigin(env.NEXT_PUBLIC_APP_URL) ?? fallback;
  return `${origin}/${locale}/pricing`;
}

export function parseNeutralPricingPlan(params: PricingSearchParams): SelfServePlanId | null {
  if (!params || Object.keys(params).length !== 1 || typeof params.plan !== 'string') return null;
  return SELF_SERVE_PLANS.has(params.plan as SelfServePlanId)
    ? (params.plan as SelfServePlanId)
    : null;
}
