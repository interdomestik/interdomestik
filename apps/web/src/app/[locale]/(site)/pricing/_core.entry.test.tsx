import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectCommercialTerms } from '@/test/commercial-terms-test-utils';
import { expectSuccessFeeCalculator } from '@/test/success-fee-calculator-test-utils';
import { LOCALES } from '@/i18n/locales';
import { formatPublicPlanPrice, PUBLIC_PLAN_ORDER } from '@/lib/public-plans';
import { hoisted, installPricingPageHooks } from './_core.entry.test-support';
import PricingPage from './_core.entry';
import { PricingPageInformation } from './pricing-page-information';

type TranslationMessages = NonNullable<
  Parameters<typeof import('next-intl').createTranslator>[0]['messages']
>;

const pricingCatalogues = import.meta.glob<typeof import('@/messages/en/pricing.json')>(
  '/src/messages/*/pricing.json',
  { eager: true, import: 'default' }
);
const termsCatalogues = import.meta.glob<typeof import('@/messages/en/commercialTerms.json')>(
  '/src/messages/*/commercialTerms.json',
  { eager: true, import: 'default' }
);
const coverageCatalogues = import.meta.glob<typeof import('@/messages/en/coverageMatrix.json')>(
  '/src/messages/*/coverageMatrix.json',
  { eager: true, import: 'default' }
);

function expectPricingCoverage() {
  const matrix = within(screen.getByTestId('pricing-coverage-matrix'));
  expect(matrix.getByText('coverageMatrix.title')).toBeInTheDocument();
  expect(matrix.getAllByText('coverageMatrix.rows.vehicle.title')).toHaveLength(1);
  expect(matrix.getAllByText('coverageMatrix.columns.included')).toHaveLength(5);
}

function openRule(container: HTMLElement, title: string) {
  const summary = within(container).getByText(title, { selector: 'summary > span', exact: true });
  expect(summary.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(summary);
  expect(summary.closest('details')).toHaveAttribute('open');
}

describe('PricingPage server shell', () => {
  installPricingPageHooks();

  it('C29 passes only the trusted pricing entry and validated plan under the header tenant without a server session', async () => {
    hoisted.keepParkedPath = true;
    const tree = await PricingPage({
      params: Promise.resolve({ locale: 'sq' }),
      searchParams: Promise.resolve({ plan: 'family' }),
    });

    expect(tree).toBeTruthy();
    render(tree);

    fireEvent.click(screen.getByTestId('pricing-comparison-toggle'));
    fireEvent.click(screen.getByTestId('pricing-conditions-toggle'));
    openRule(
      screen.getByTestId('pricing-comparison-toggle').closest('details')!,
      'pricing.scope.eyebrow'
    );
    openRule(
      screen.getByTestId('pricing-conditions-toggle').closest('details')!,
      'pricing.successFeeCalculator.eyebrow'
    );

    expectPricingCoverage();
    expect(screen.queryByTestId('register-success-fee-calculator')).not.toBeInTheDocument();
    expect(screen.queryByTestId('register-billing-terms')).not.toBeInTheDocument();
    expect(screen.queryByTestId('register-coverage-matrix')).not.toBeInTheDocument();
    expect(screen.getByTestId('pricing-commercial-disclaimers')).toBeInTheDocument();
    expectSuccessFeeCalculator({ sectionTestId: 'pricing-success-fee-calculator' });
    expectCommercialTerms({ sectionTestId: 'pricing-billing-terms' });
    expect(screen.getByText('pricing.disclaimers.freeStart.title')).toBeInTheDocument();
    expect(screen.getByText('pricing.disclaimers.hotline.title')).toBeInTheDocument();
    expect(screen.getByText('pricing.scope.title')).toBeInTheDocument();
    expect(screen.getByText('pricing.scope.guidance.title')).toBeInTheDocument();
    expect(screen.getByText('pricing.scope.outOfScope.title')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('pricing-scope-tree')).getByText('pricing.scope.boundary.title')
    ).toBeInTheDocument();
    expect(hoisted.pricingPageRuntimeMock).toHaveBeenCalledWith({
      billingTestMode: false,
      billingTenantId: 'tenant_ks',
      checkoutConfig: expect.objectContaining({
        entity: 'ks',
        tenantId: 'tenant_ks',
      }),
      entityDisclosure: hoisted.entityDisclosure,
      neutralEntryPlan: 'family',
      neutralPricingEntryUrl: 'https://ida.example.test/sq/pricing',
    });
    expect(hoisted.headersMock).toHaveBeenCalledOnce();
    expect(hoisted.authorize).toHaveBeenCalledExactlyOnceWith('tenant_ks');
    expect(hoisted.getSessionMock).not.toHaveBeenCalled();
  });

  it('exposes register commercial promise markers when reached from the register entry', async () => {
    const tree = await PricingPage({
      params: Promise.resolve({ locale: 'sq' }),
      searchParams: Promise.resolve({ entry: 'register' }),
    });

    render(tree);

    fireEvent.click(screen.getByTestId('pricing-comparison-toggle'));
    fireEvent.click(screen.getByTestId('pricing-conditions-toggle'));
    openRule(
      screen.getByTestId('pricing-conditions-toggle').closest('details')!,
      'pricing.successFeeCalculator.eyebrow'
    );

    expectSuccessFeeCalculator({ sectionTestId: 'pricing-success-fee-calculator' });
    expectCommercialTerms({ sectionTestId: 'pricing-billing-terms' });
    expectPricingCoverage();
    expect(screen.getByTestId('register-success-fee-calculator')).toBeVisible();
    expect(screen.getByTestId('register-billing-terms')).toBeVisible();
    expect(screen.getByTestId('register-coverage-matrix')).toBeVisible();
  });

  it('opens comparison and all billing terms before a plan is chosen', async () => {
    hoisted.keepParkedPath = true;
    render(await PricingPage({ params: Promise.resolve({ locale: 'sq' }) }));

    const comparison = screen.getByTestId('pricing-comparison-toggle');
    const conditions = screen.getByTestId('pricing-conditions-toggle');
    const terms = screen.getByTestId('pricing-billing-terms');
    const matrix = screen.getByTestId('pricing-coverage-matrix');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(comparison.closest('details')).not.toHaveAttribute('open');
    expect(conditions.closest('details')).not.toHaveAttribute('open');
    expect(screen.queryByTestId('pricing-office-contact')).not.toBeInTheDocument();

    fireEvent.click(comparison);
    expect(comparison.closest('details')).toHaveAttribute('open');
    expect(matrix).toBeVisible();
    fireEvent.click(comparison);
    expect(comparison.closest('details')).not.toHaveAttribute('open');

    fireEvent.click(conditions);
    expect(conditions.closest('details')).toHaveAttribute('open');
    openRule(terms, 'commercialTerms.sections.annualBilling.title');
    expect(within(terms).getByText('commercialTerms.sections.annualBilling.body')).toBeVisible();
    openRule(terms, 'commercialTerms.sections.cancellation.title');
    expect(within(terms).getByText('commercialTerms.sections.cancellation.body')).toBeVisible();
    openRule(terms, 'commercialTerms.footer.title');
    expect(within(terms).getByText('commercialTerms.footer.body')).toBeVisible();
    openRule(conditions.closest('details')!, 'pricing.scope.boundary.title');
    expect(
      within(conditions.closest('details')!).getByText('pricing.scope.boundary.items.0')
    ).toBeVisible();
    expect(screen.queryByTestId('pricing-precheckout-confirmation')).not.toBeInTheDocument();
    fireEvent.click(conditions);
    expect(conditions.closest('details')).not.toHaveAttribute('open');
  });

  it.each(LOCALES)('omits 24/7 and unlimited advice promises from %s plan copy', locale => {
    const { page, basic, standard, family, business } =
      pricingCatalogues[`/src/messages/${locale}/pricing.json`].pricing;
    const planCopy = JSON.stringify([page, basic, standard, family, business]);
    expect
      .soft(planCopy)
      .not.toMatch(/24\s*[/×x]\s*7|round.the.clock|rund um die Uhr|деноноќ|danonoć/i);
    expect.soft(planCopy).not.toMatch(/pa\s*kufi|unlimited|unbegrenzt|неогранич|neogranič/i);
  });

  it.each(LOCALES)('shows complete annual conditions from the %s catalogue', async locale => {
    const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl');
    const messages = pricingCatalogues[`/src/messages/${locale}/pricing.json`];
    const terms = termsCatalogues[`/src/messages/${locale}/commercialTerms.json`];
    const coverage = coverageCatalogues[`/src/messages/${locale}/coverageMatrix.json`];
    render(
      <PricingPageInformation
        commercialTerms={createTranslator<TranslationMessages, 'commercialTerms'>({
          locale,
          messages: terms,
          namespace: 'commercialTerms',
        })}
        coverageMatrix={createTranslator<TranslationMessages, 'coverageMatrix'>({
          locale,
          messages: coverage,
          namespace: 'coverageMatrix',
        })}
        locale={locale}
        registerEntry={false}
        title={messages.pricing.title}
        t={createTranslator<TranslationMessages, 'pricing'>({
          locale,
          messages,
          namespace: 'pricing',
        })}
      />
    );

    const compare = screen.getByTestId('pricing-comparison-toggle');
    expect(compare).toHaveTextContent(messages.pricing.page.compare);
    fireEvent.click(compare);
    for (const id of PUBLIC_PLAN_ORDER) {
      const price = formatPublicPlanPrice(id, locale).replaceAll('\u00a0', ' ');
      const plan = within(screen.getByTestId(`pricing-comparison-${id}`));
      expect(plan.getByText(price)).toBeVisible();
      const features = plan.queryAllByRole('listitem');
      expect(features).toHaveLength(id === 'free' ? 0 : messages.pricing[id].features.length);
      for (const feature of features) {
        expect(feature).toHaveTextContent(/\S/);
        expect(feature).not.toHaveTextContent(/\.features\.\d+$/);
      }
    }
    const rows = screen.getByTestId('pricing-coverage-rows');
    for (const row of Object.values(coverage.coverageMatrix.rows)) {
      openRule(rows, row.title);
      const details = within(within(rows).getByText(row.title).closest('details')!);
      expect(details.getByText(row.description, { exact: true })).toBeVisible();
      const answers = details.getAllByRole('definition');
      expect(answers).toHaveLength(3);
      expect(answers[0]).toHaveTextContent(row.included);
      expect(answers[1]).toHaveTextContent(row.escalation);
      expect(answers[2]).toHaveTextContent(row.referral);
    }
    fireEvent.click(compare);
    const conditions = screen.getByTestId('pricing-conditions-toggle');
    expect(conditions).toHaveTextContent(messages.pricing.page.conditions);
    fireEvent.click(conditions);
    const termsSection = screen.getByTestId('pricing-billing-terms');
    const billingTerms = within(termsSection);
    expect(messages.pricing.page).not.toHaveProperty('allPlansTerms');
    expect(termsSection.firstElementChild).toHaveTextContent(terms.commercialTerms.eyebrow);
    for (const section of Object.values(terms.commercialTerms.sections)) {
      openRule(termsSection, section.title);
      expect(billingTerms.getByText(section.body, { exact: true })).toBeVisible();
    }
    openRule(termsSection, terms.commercialTerms.footer.title);
    expect(
      billingTerms.getByText(terms.commercialTerms.footer.body, { exact: true })
    ).toBeVisible();
  });

  it('keeps rendering the pricing shell during local sandbox builds when checkout config is unavailable', async () => {
    hoisted.keepParkedPath = true;
    process.env.NEXT_PUBLIC_PADDLE_ENV = 'sandbox';
    delete process.env.VERCEL_ENV;

    const checkoutConfigError = new Error('missing public sandbox checkout config');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    hoisted.getPublicBillingCheckoutConfigMock.mockImplementationOnce(() => {
      throw checkoutConfigError;
    });

    const tree = await PricingPage({
      params: Promise.resolve({ locale: 'sq' }),
    });

    render(tree);

    expect(hoisted.pricingPageRuntimeMock).toHaveBeenCalledWith(
      expect.objectContaining({ checkoutConfig: null, entityDisclosure: null })
    );
    expect(warnSpy).toHaveBeenCalledWith(
      'Public Paddle checkout config unavailable for pricing page:',
      checkoutConfigError
    );

    warnSpy.mockRestore();
  });

  it('fails closed in production Paddle mode when public checkout config is unavailable', async () => {
    hoisted.keepParkedPath = true;
    vi.stubEnv('NEXT_PUBLIC_PADDLE_ENV', 'production');
    delete process.env.VERCEL_ENV;

    const checkoutConfigError = new Error('missing public production checkout config');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    hoisted.getPublicBillingCheckoutConfigMock.mockImplementationOnce(() => {
      throw checkoutConfigError;
    });

    await expect(
      PricingPage({
        params: Promise.resolve({ locale: 'sq' }),
      })
    ).rejects.toThrow(checkoutConfigError);

    expect(hoisted.pricingPageRuntimeMock).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();

    warnSpy.mockRestore();
  });
});
