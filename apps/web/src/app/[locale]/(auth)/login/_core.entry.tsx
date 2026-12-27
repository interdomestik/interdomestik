import 'server-only';

// The neutral entry reuses the single exact host-admission authority that the sign-in route uses;
// this pure module derives no tenant and owns no routing.
import { resolveNeutralEmailSignInHost } from '@/app/api/auth/[...all]/neutral-email-sign-in-admission';
import { ClearAccountTabMarker } from '@/components/auth/clear-account-tab-marker';
import { LoginForm } from '@/components/auth/login-form';
import { resolveSafeNextPath } from '@/components/auth/login-next-path';
import { getSessionSafe } from '@/components/shell/session';
import { getCanonicalRouteForRole } from '@/lib/canonical-routes';
import { hasGitHubOAuthCredentials } from '@/lib/auth/social-providers';
import { resolvePublicAdmissionTenant } from '@/lib/tenant/public-admission-tenant';
import { readPublicOffer } from '@/lib/tenant/public-offer';
import { resolveTenantContextFromRequest } from '@/lib/tenant/tenant-request';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getLoginTenantBootstrapRedirect } from './_core';
import { AuthPortalHero, AuthPortalShell, type PortalCopy } from './auth-portal-shell';
import { createLoginEntryTiming } from './login-entry-timing';
import { SavedDraftSignInEntry } from './saved-draft-sign-in';

type LoginSearchParams = {
  tenantId?: string | string[];
  plan?: string | string[];
  next?: string | string[];
};

type Props = {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<LoginSearchParams>;
};

// Duplicate query values are ambiguous continuation input, so only a single value is honored.
function readSingleQueryValue(value: string | string[] | undefined): string | null {
  return typeof value === 'string' ? value : null;
}

export default async function LoginPage({ params, searchParams }: Props) {
  // Disabled by default; see login-entry-timing.ts for the bounded Preview activation contract.
  const timing = createLoginEntryTiming();
  try {
    const { locale } = await params;
    setRequestLocale(locale);

    const resolvedSearchParams = searchParams ? await searchParams : undefined;
    const tenantIdFromQuery = readSingleQueryValue(resolvedSearchParams?.tenantId);
    const planIdFromQuery = readSingleQueryValue(resolvedSearchParams?.plan);
    const nextPathFromQuery = readSingleQueryValue(resolvedSearchParams?.next);

    const endSessionPhase = timing.begin('session');
    const session = await getSessionSafe('LoginPage');
    endSessionPhase();
    timing.sessionResolved(Boolean(session));
    const sessionRole = session?.user?.role;
    if (sessionRole) {
      // An already-authenticated visit still honors a validated role-scoped continuation; the server
      // cannot read the request fragment, so client saved-draft hash handling stays in the form.
      const safeNextPath = resolveSafeNextPath(nextPathFromQuery, sessionRole, locale);
      if (safeNextPath) {
        timing.mark('redirect_requested');
        redirect(safeNextPath);
      }

      const canonical = getCanonicalRouteForRole(sessionRole, locale);
      if (canonical) {
        timing.mark('redirect_requested');
        redirect(canonical);
      }
    }

    // On an exact admitted neutral host there is no implicit tenant: the legacy resolver would hand
    // back the default public tenant (or a stale cookie), and that would be submitted as an implicit
    // hint that denies a normal login from another tenant. Every other host — country/pilot alias,
    // loopback, unknown, and any rejected neutral candidate — keeps its resolved context.
    const endTenantContextPhase = timing.begin('tenant_context');
    const requestHeaders = await headers();
    const neutralHostDecision = resolveNeutralEmailSignInHost(requestHeaders);
    const tenantContext = await resolveTenantContextFromRequest();
    endTenantContextPhase();
    const tenantIdFromContext =
      neutralHostDecision === 'admitted' || tenantContext.kind !== 'tenant'
        ? null
        : tenantContext.tenantId;
    const bootstrapRedirect = getLoginTenantBootstrapRedirect({
      locale,
      tenantIdFromQuery,
      planIdFromQuery,
      nextPathFromQuery,
      tenantIdFromContext,
    });
    if (bootstrapRedirect) {
      timing.mark('redirect_requested');
      redirect(bootstrapRedirect);
    }

    // Neutral entry: returning customers submit credentials without choosing a country/tenant. Only a
    // deliberate host/context tenant is server-resolved here; a validated `tenantId` request stays on
    // the URL and the form carries it as explicit context itself. Keeping the two apart is what lets
    // the social onboarding intent stay `deferred` on the neutral entry and `resolved` on a country
    // host.
    const resolvedTenantId = tenantIdFromContext;

    // Decides one link only: the form never offers a membership that cannot be bought now.
    const { salesOpen } = await readPublicOffer(resolvePublicAdmissionTenant(requestHeaders));

    const endTranslationsPhase = timing.begin('translations');
    const t = await getTranslations({ locale, namespace: 'auth.login' });
    endTranslationsPhase();

    const portalCopy: PortalCopy = {
      eyebrow: t('portal.eyebrow'),
      panelTitle: t('portal.panelTitle'),
      panelBody: t('portal.panelBody'),
      formRegionLabel: t('portal.formRegionLabel'),
      chips: [t('portal.chipSecure'), t('portal.chipStatus'), t('portal.chipDocuments')],
    };

    const page = (
      <AuthPortalShell locale={locale} formRegionLabel={portalCopy.formRegionLabel}>
        {!session && <ClearAccountTabMarker />}
        <SavedDraftSignInEntry locale={locale} />
        <LoginForm
          githubOAuthEnabled={hasGitHubOAuthCredentials()}
          salesOpen={salesOpen}
          tenantId={resolvedTenantId ?? undefined}
        />
        <AuthPortalHero copy={portalCopy} />
      </AuthPortalShell>
    );
    timing.mark('entry_returned');
    return page;
  } finally {
    timing.finishOnce();
  }
}
export { generateMetadata, generateViewport } from '@/app/_segment-exports';
