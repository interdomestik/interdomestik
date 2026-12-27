import { HomeDisclosure } from '@/app/[locale]/components/home/home-disclosure';
import { buildCommercialTermsProps } from '@/components/commercial/billing-terms-content';
import { ClaimScopeTree } from '@/components/commercial/claim-scope-tree';
import { buildClaimScopeTreeProps } from '@/components/commercial/claim-scope-tree-content';
import { buildCoverageMatrixProps } from '@/components/commercial/coverage-matrix-content';
import type { EntityDisclosureNoticeModel } from '@/components/commercial/entity-disclosure-notice';
import { SuccessFeeCalculatorSurface } from '@/components/commercial/success-fee-calculator-surface';
import { getPublicPlanDisplay } from '@/components/pricing/pricing-table/plan-model';
import { Link } from '@/i18n/routing';
import { PUBLIC_PLANS, PUBLIC_PLAN_ORDER } from '@/lib/public-plans';
import { Card } from '@interdomestik/ui';
import { ArrowLeft, Columns2, Info, Phone } from 'lucide-react';
import type { getTranslations } from 'next-intl/server';
import { PricingCoverageRows, PricingTermRows } from './pricing-information-rows';

const actionClass =
  'inline-flex min-h-11 min-w-11 max-w-full items-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

type PricingPageInformationProps = Readonly<{
  commercialTerms: Awaited<ReturnType<typeof getTranslations<'commercialTerms'>>>;
  coverageMatrix: Awaited<ReturnType<typeof getTranslations<'coverageMatrix'>>>;
  entity?: EntityDisclosureNoticeModel | null;
  locale: string;
  registerEntry: boolean;
  title: string;
  t: Awaited<ReturnType<typeof getTranslations<'pricing'>>>;
}>;

export function PricingPageInformation({
  commercialTerms,
  coverageMatrix,
  entity,
  locale,
  registerEntry,
  title,
  t,
}: PricingPageInformationProps) {
  return (
    <div className="mx-auto mb-3 max-w-[46rem]">
      <Link href="/" className={`${actionClass} !px-0`}>
        <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
        {t('page.home')}
      </Link>
      <h1 className="mt-2 mb-3 !max-w-none !text-xl md:!text-3xl">{title}</h1>
      <Card className="mb-2 flex min-h-[4.5rem] flex-row items-center justify-between gap-2 overflow-hidden rounded-2xl border-0 bg-[hsl(var(--primary-soft))] py-0 pl-4 shadow-none md:min-h-[6.75rem]">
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
            <PricingCoverageRows
              {...buildCoverageMatrixProps(coverageMatrix, 'pricing-coverage-matrix')}
            />
          </div>
          <div className="border-t border-border">
            <HomeDisclosure label={t('scope.eyebrow')} plain summaryTestId="pricing-scope-toggle">
              <ClaimScopeTree {...buildClaimScopeTreeProps(t, 'pricing-scope-tree')} plain />
            </HomeDisclosure>
          </div>
        </HomeDisclosure>
        <HomeDisclosure
          icon={Info}
          label={t('page.conditions')}
          summaryTestId="pricing-conditions-toggle"
        >
          <div>
            <div data-testid={registerEntry ? 'register-billing-terms' : undefined}>
              <PricingTermRows
                {...buildCommercialTermsProps(commercialTerms, 'pricing-billing-terms')}
              />
            </div>
            <div className="border-y border-border">
              <HomeDisclosure label={t('scope.boundary.title')} plain>
                <p className="text-sm">{t('scope.boundary.items.0')}</p>
              </HomeDisclosure>
            </div>
            <section className="mt-3" data-testid="pricing-commercial-disclaimers">
              <p className="text-sm font-semibold text-muted-foreground">
                {t('disclaimers.eyebrow')}
              </p>
              <div className="divide-y divide-border">
                {(['freeStart', 'hotline'] as const).map(rule => (
                  <HomeDisclosure key={rule} label={t(`disclaimers.${rule}.title`)} plain>
                    <p className="text-sm">{t(`disclaimers.${rule}.body`)}</p>
                  </HomeDisclosure>
                ))}
              </div>
            </section>
            <div className="border-t border-border">
              <HomeDisclosure
                label={t('successFeeCalculator.eyebrow')}
                plain
                summaryTestId="pricing-calculator-toggle"
              >
                <SuccessFeeCalculatorSurface
                  entity={entity}
                  locale={locale}
                  registerEntry={registerEntry}
                  surface="pricing"
                  t={t}
                />
              </HomeDisclosure>
            </div>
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
      <path d="M34 0h98v90H8C4 61 12 26 34 0Z" className="fill-[hsl(var(--primary-mark))]" />
      <circle cx="90" cy="30" r="22" className="fill-[hsl(var(--warning-border))]" />
      <path
        d="M14 73q24-20 51-6 26-12 52 6-51 23-103 0Z"
        className="fill-[hsl(var(--success-border))]"
      />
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
