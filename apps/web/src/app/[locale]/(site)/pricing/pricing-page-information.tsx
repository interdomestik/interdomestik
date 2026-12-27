import { HomeDisclosure } from '@/app/[locale]/components/home/home-disclosure';
import { CommercialBillingTerms } from '@/components/commercial/billing-terms';
import { buildCommercialTermsProps } from '@/components/commercial/billing-terms-content';
import { ClaimScopeTree } from '@/components/commercial/claim-scope-tree';
import { buildClaimScopeTreeProps } from '@/components/commercial/claim-scope-tree-content';
import { CommercialDisclaimerNotice } from '@/components/commercial/commercial-disclaimer-notice';
import { CoverageMatrix } from '@/components/commercial/coverage-matrix';
import { buildCoverageMatrixProps } from '@/components/commercial/coverage-matrix-content';
import type { EntityDisclosureNoticeModel } from '@/components/commercial/entity-disclosure-notice';
import { SuccessFeeCalculatorSurface } from '@/components/commercial/success-fee-calculator-surface';
import { getPublicPlanDisplay } from '@/components/pricing/pricing-table/plan-model';
import { Link } from '@/i18n/routing';
import { PUBLIC_PLANS, PUBLIC_PLAN_ORDER } from '@/lib/public-plans';
import { PUBLIC_FREE_START_ENTRY_HREF } from '@/lib/public-membership-entry';
import { Card } from '@interdomestik/ui';
import { ArrowLeft, Columns2, Info, Phone } from 'lucide-react';
import type { getTranslations } from 'next-intl/server';

const actionClass =
  'inline-flex min-h-11 min-w-11 max-w-full items-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

type PricingPageInformationProps = Readonly<{
  commercialTerms: Awaited<ReturnType<typeof getTranslations<'commercialTerms'>>>;
  coverageMatrix: Awaited<ReturnType<typeof getTranslations<'coverageMatrix'>>>;
  entity?: EntityDisclosureNoticeModel | null;
  freeStart?: string;
  locale: string;
  registerEntry: boolean;
  title: string;
  t: Awaited<ReturnType<typeof getTranslations<'pricing'>>>;
}>;

export function PricingPageInformation({
  commercialTerms,
  coverageMatrix,
  entity,
  freeStart,
  locale,
  registerEntry,
  title,
  t,
}: PricingPageInformationProps) {
  return (
    <div className="mx-auto mb-3 max-w-[46rem] space-y-2">
      <Link href="/" className={actionClass}>
        <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
        {t('page.home')}
      </Link>
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <Card className="flex min-h-[4.5rem] flex-row items-center justify-between gap-2 overflow-hidden rounded-2xl border-0 bg-primary/10 py-0 pl-4 shadow-none md:min-h-[6.75rem]">
        <div className="min-w-0 py-2">
          <p className="max-w-[12ch] text-lg leading-tight font-semibold tracking-tight md:max-w-none md:text-2xl">
            {t('page.question')}
          </p>
          <p className="mt-1 hidden text-sm text-muted-foreground md:block">
            {t('page.explainer')}
          </p>
        </div>
        <PricingFolder />
      </Card>
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start gap-1 [--home-edge:transparent] [--home-primary:var(--primary)] [--home-shadow:none] [--home-surface:var(--card)] [&>details[open]]:col-span-2 [&>details:not([open])]:bg-transparent [&>details:not([open])>summary]:min-h-11 [&>details:not([open])>summary]:px-1 [&>details:not([open])>summary]:py-1 [&>details:not([open])>summary>svg:last-child]:hidden [&>details:nth-child(2):not([open])>summary]:justify-end">
        <HomeDisclosure
          icon={Columns2}
          label={t('page.compare')}
          summaryTestId="pricing-comparison-toggle"
        >
          <PlanComparison locale={locale} t={t} />
          <p className="mb-4 text-sm text-muted-foreground">{t('subtitle')}</p>
          <div
            className="mb-4"
            data-testid={registerEntry ? 'register-coverage-matrix' : undefined}
          >
            <CoverageMatrix
              {...buildCoverageMatrixProps(coverageMatrix, 'pricing-coverage-matrix')}
            />
          </div>
          <ClaimScopeTree {...buildClaimScopeTreeProps(t, 'pricing-scope-tree')} />
        </HomeDisclosure>
        <HomeDisclosure
          icon={Info}
          label={t('page.conditions')}
          summaryTestId="pricing-conditions-toggle"
        >
          <div className="space-y-4">
            {freeStart && (
              <Link href={PUBLIC_FREE_START_ENTRY_HREF} className={actionClass}>
                {freeStart}
              </Link>
            )}
            <div data-testid={registerEntry ? 'register-billing-terms' : undefined}>
              <CommercialBillingTerms
                {...buildCommercialTermsProps(commercialTerms, 'pricing-billing-terms')}
              />
            </div>
            <p className="rounded-xl border border-border bg-card p-4 text-sm text-card-foreground">
              {t('scope.boundary.items.0')}
            </p>
            <CommercialDisclaimerNotice
              sectionTestId="pricing-commercial-disclaimers"
              eyebrow={t('disclaimers.eyebrow')}
              items={[
                { title: t('disclaimers.freeStart.title'), body: t('disclaimers.freeStart.body') },
                { title: t('disclaimers.hotline.title'), body: t('disclaimers.hotline.body') },
              ]}
            />
            <SuccessFeeCalculatorSurface
              entity={entity}
              locale={locale}
              registerEntry={registerEntry}
              surface="pricing"
              t={t}
            />
          </div>
        </HomeDisclosure>
      </div>
    </div>
  );
}

const featureCounts = { standard: 6, family: 4, business: 5 } as const;

function PlanComparison({ locale, t }: Pick<PricingPageInformationProps, 'locale' | 't'>) {
  return (
    <ul className="mb-4 divide-y divide-border" data-testid="pricing-plan-comparison">
      {PUBLIC_PLAN_ORDER.map(id => {
        const display = getPublicPlanDisplay(id, t, locale);
        const limit = PUBLIC_PLANS[id].limit;
        return (
          <li key={id} className="py-3" data-testid={`pricing-comparison-${id}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-semibold">{display.name}</h2>
                <p className="text-sm text-muted-foreground">{display.summary}</p>
              </div>
              <div className="max-w-[34%] text-end">
                <p className="font-semibold text-primary">{display.price}</p>
                {display.period && (
                  <p className="text-xs text-muted-foreground">{display.period}</p>
                )}
              </div>
            </div>
            {id !== 'free' && (
              <>
                <p className="mt-2 text-sm">{t(`${id}.description`)}</p>
                <ul className="mt-1 list-disc space-y-1 ps-5 text-sm">
                  {Array.from({ length: featureCounts[id] }, (_, index) => (
                    <li key={index}>
                      {t(`${id}.features.${index}`, limit === null ? undefined : { limit })}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function PricingFolder() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 132 90"
      className="h-[72px] w-[96px] shrink-0 text-primary min-[390px]:w-[112px] md:h-[108px] md:w-[144px]"
    >
      <path d="M48 0h84v90H28C15 63 22 29 48 0Z" className="fill-primary/10" />
      <circle cx="90" cy="32" r="22" className="fill-accent" />
      <ellipse cx="67" cy="74" rx="44" ry="8" className="fill-primary/20" />
      <g stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
        <path d="M29 61V29q0-4 4-4h23l9 8h40v34H29Z" className="fill-primary/30" />
        <rect x="46" y="17" width="48" height="46" rx="4" className="fill-card" />
        <path d="M55 27h30m-30 9h20" strokeLinecap="round" />
        <path d="M23 47h89l-10 24H31Z" className="fill-primary/75" />
        <path d="M34 54h23" className="stroke-primary-foreground" strokeLinecap="round" />
        <circle cx="99" cy="59" r="15" className="fill-card" />
        <path d="m92 59 5 5 9-10" strokeWidth="3" strokeLinecap="round" />
      </g>
    </svg>
  );
}

export function PricingClosedNotice({
  contact,
  notice,
}: Readonly<{ contact: { href: string; label: string } | null; notice: string }>) {
  return (
    <div className="mx-auto mt-2 max-w-[46rem] px-2 text-center">
      <p className="text-sm text-muted-foreground" data-testid="pricing-checkout-closed">
        {notice}
      </p>
      {contact && (
        <a href={contact.href} className={actionClass} data-testid="pricing-office-contact">
          <Phone aria-hidden="true" className="size-4 shrink-0" />
          {contact.label}
        </a>
      )}
    </div>
  );
}
