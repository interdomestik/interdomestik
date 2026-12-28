import { PricingPlanPreview } from '@/components/pricing/pricing-table/plan-preview';
import { generateLocaleStaticParams } from '@/app/_locale-static-params';
import { readPublicContactCountry } from '@/lib/public-contact-country';
import { isBillingTestActivationEnabled, releaseClass } from '@/lib/runtime-environment';
import { getSupportContacts } from '@/lib/support-contacts';
import { resolvePublicAdmissionTenant } from '@/lib/tenant/public-admission-tenant';
import {
  authorizeOpenPublicIntake,
  isPublicCheckoutOpen,
} from '@/lib/tenant/public-intake-admission';
import { PADDLE_CLOSED } from '@interdomestik/domain-membership-billing/paddle-closed';
import {
  getPublicBillingCheckoutConfig,
  type PublicBillingCheckoutConfig,
  resolveBillingEntityForTenantId,
  resolveBillingEntityFromPathSegment,
  resolveBillingTenantIdForEntity,
} from '@interdomestik/domain-membership-billing/paddle-server';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import {
  buildNeutralPricingEntryUrl,
  parseNeutralPricingPlan,
} from './neutral-pricing-entry.server';
import { PricingPageRuntime } from './pricing-page-runtime';
import { PricingPageInformation, PricingClosedNotice } from './pricing-page-information';

type PricingPageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}>;
export async function generateMetadata({ params }: PricingPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'pricing.meta' });
  return {
    title: t('title'),
    description: t('description'),
  };
}

type AdmissionTenantId = ReturnType<typeof resolvePublicAdmissionTenant>;

function resolvePricingBillingTenant(env: NodeJS.ProcessEnv, admissionTenantId: AdmissionTenantId) {
  const configuredEntity = resolveBillingEntityFromPathSegment(env.PADDLE_DEFAULT_BILLING_ENTITY);
  // The disposable CI billing fixture has no configured provider entity.
  const billingEntity =
    configuredEntity ??
    (releaseClass(env) === 'local-e2e' && isBillingTestActivationEnabled(env)
      ? resolveBillingEntityForTenantId(admissionTenantId)
      : null);
  const billingTenantId = billingEntity ? resolveBillingTenantIdForEntity(billingEntity) : null;
  return { billingEntity, billingTenantId };
}

function checkoutConfigHasWrongTenant(
  checkoutConfig: PublicBillingCheckoutConfig | null,
  admissionTenantId: AdmissionTenantId
) {
  return checkoutConfig && checkoutConfig.tenantId !== admissionTenantId;
}

export default async function PricingPage({ params, searchParams }: PricingPageProps) {
  const { locale } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const isRegisterEntry = resolvedSearchParams?.entry === 'register';
  const [t, hero, coverageMatrix, commercialTerms] = await Promise.all([
    getTranslations({ locale, namespace: 'pricing' }),
    getTranslations({ locale, namespace: 'hero' }),
    getTranslations({ locale, namespace: 'coverageMatrix' }),
    getTranslations({ locale, namespace: 'commercialTerms' }),
  ]);
  const billingTestMode = process.env.NEXT_PUBLIC_BILLING_TEST_MODE === '1';
  const admissionTenantId = resolvePublicAdmissionTenant(await headers());
  const authority = await authorizeOpenPublicIntake(admissionTenantId);
  let checkoutOpen = false;
  let checkoutConfig: PublicBillingCheckoutConfig | null = null;
  if (!PADDLE_CLOSED) {
    const { billingEntity, billingTenantId } = resolvePricingBillingTenant(
      process.env,
      admissionTenantId
    );
    const checkoutEntity = billingTestMode
      ? billingEntity
      : (resolveBillingEntityFromPathSegment(process.env.NEXT_PUBLIC_PADDLE_BILLING_ENTITY) ??
        billingEntity);
    checkoutOpen = Boolean(
      authority &&
      admissionTenantId === billingTenantId &&
      checkoutEntity &&
      resolveBillingTenantIdForEntity(checkoutEntity) === admissionTenantId &&
      (await isPublicCheckoutOpen(authority))
    );
  }
  if (checkoutOpen && !billingTestMode) {
    try {
      checkoutConfig = getPublicBillingCheckoutConfig();
    } catch (error) {
      if (
        process.env.VERCEL_ENV !== 'production' &&
        process.env.NEXT_PUBLIC_PADDLE_ENV !== 'production'
      ) {
        console.warn('Public Paddle checkout config unavailable for pricing page:', error);
      } else {
        throw error;
      }
    }
  }
  if (checkoutConfigHasWrongTenant(checkoutConfig, admissionTenantId)) {
    checkoutOpen = false;
    checkoutConfig = null;
  }
  return renderPricingPageWithContact({
    admissionTenantId,
    authority,
    billingTestMode,
    checkoutConfig,
    checkoutOpen,
    commercialTerms,
    coverageMatrix,
    hero,
    isRegisterEntry,
    locale,
    resolvedSearchParams,
    t,
  });
}

function renderPricingPageWithContact(
  props: Omit<Parameters<typeof renderPricingPage>[0], 'closedContact'>
) {
  if (props.checkoutOpen) return renderPricingPage({ ...props, closedContact: null });
  return readClosedContact(props.locale).then(closedContact =>
    renderPricingPage({ ...props, closedContact })
  );
}

async function readClosedContact(locale: string) {
  const [tenantId, footer] = await Promise.all([
    readPublicContactCountry(),
    getTranslations({ locale, namespace: 'footer' }),
  ]);
  return { href: getSupportContacts({ locale, tenantId }).telHref, label: footer('contact') };
}

function renderPricingPage({
  admissionTenantId,
  authority,
  billingTestMode,
  checkoutConfig,
  checkoutOpen,
  closedContact,
  commercialTerms,
  coverageMatrix,
  hero,
  isRegisterEntry,
  locale,
  resolvedSearchParams,
  t,
}: Readonly<{
  admissionTenantId: AdmissionTenantId;
  authority: Awaited<ReturnType<typeof authorizeOpenPublicIntake>>;
  billingTestMode: boolean;
  checkoutConfig: PublicBillingCheckoutConfig | null;
  checkoutOpen: boolean;
  closedContact: Awaited<ReturnType<typeof readClosedContact>> | null;
  commercialTerms: Awaited<ReturnType<typeof getTranslations<'commercialTerms'>>>;
  coverageMatrix: Awaited<ReturnType<typeof getTranslations<'coverageMatrix'>>>;
  hero: Awaited<ReturnType<typeof getTranslations<'hero'>>>;
  isRegisterEntry: boolean;
  locale: string;
  resolvedSearchParams: Awaited<PricingPageProps['searchParams']>;
  t: Awaited<ReturnType<typeof getTranslations<'pricing'>>>;
}>) {
  return (
    <main
      className="bg-background px-4 pb-16 pt-3 min-[390px]:px-5 md:pt-7 [overflow-wrap:anywhere]"
      data-wp18-theme="public"
      data-testid="pricing-page-ready"
      data-billing-test-mode={billingTestMode ? '1' : '0'}
    >
      <div
        data-testid="pricing-page"
        data-billing-test-mode={billingTestMode ? '1' : '0'}
        className="sr-only"
      />
      <PricingPageInformation
        commercialTerms={commercialTerms}
        coverageMatrix={coverageMatrix}
        entity={checkoutConfig?.entityDisclosure}
        locale={locale}
        registerEntry={isRegisterEntry}
        title={hero('publicHome.plans')}
        t={t}
      />
      {checkoutOpen ? (
        <PricingPageRuntime
          billingTenantId={admissionTenantId}
          billingTestMode={billingTestMode}
          checkoutConfig={checkoutConfig}
          entityDisclosure={checkoutConfig?.entityDisclosure ?? null}
          neutralEntryPlan={parseNeutralPricingPlan(resolvedSearchParams)}
          neutralPricingEntryUrl={buildNeutralPricingEntryUrl(locale)}
        />
      ) : (
        <>
          <PricingPlanPreview contact={closedContact} freeStartAvailable={Boolean(authority)} />
          <PricingClosedNotice contact={closedContact} notice={t('CLOSED')} />
        </>
      )}
    </main>
  );
}

export { generateViewport } from '@/app/_segment-exports';
export const generateStaticParams = generateLocaleStaticParams;
