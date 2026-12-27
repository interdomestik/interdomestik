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
import { Link } from '@/i18n/routing';
import { PUBLIC_FREE_START_ENTRY_HREF } from '@/lib/public-membership-entry';
import { Card } from '@interdomestik/ui';
import { ArrowLeft, Columns2, FolderCheck, Info, Phone } from 'lucide-react';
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
    <div className="mx-auto mb-4 max-w-[46rem] space-y-2">
      <Link href="/" className={actionClass}>
        <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
        {t('page.home')}
      </Link>
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <Card className="flex min-h-[4.5rem] flex-row items-center justify-between gap-3 rounded-2xl border-0 bg-primary/10 px-4 py-3 shadow-none md:min-h-[6.75rem]">
        <p className="min-w-0 text-lg leading-tight font-semibold tracking-tight md:text-2xl">
          {t('page.question')}
        </p>
        <div className="shrink-0 rounded-2xl bg-primary/10 p-2 text-primary md:p-4">
          <FolderCheck aria-hidden="true" className="size-8 md:size-12" />
        </div>
      </Card>
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start gap-2 [--home-edge:hsl(var(--border))] [--home-primary:var(--primary)] [--home-shadow:none] [--home-surface:var(--card)] [&>details[open]]:col-span-2">
        <HomeDisclosure
          icon={Columns2}
          label={t('page.compare')}
          summaryTestId="pricing-comparison-toggle"
        >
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

export function PricingClosedNotice({
  contact,
  notice,
}: Readonly<{ contact: { href: string; label: string } | null; notice: string }>) {
  return (
    <div className="mx-auto mb-6 max-w-[46rem] rounded-xl border border-border bg-card px-4 py-2 text-center">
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
