import { expect, type Page } from '@playwright/test';

type Row =
  | 'public-entry-after-shortcut'
  | 'public-home-services'
  | 'public-home-membership'
  | 'public-home-contact';

export async function openPublicHomeRow(page: Page, row: Row) {
  const summary = page.getByTestId(row);
  const disclosure = summary.locator('..');
  if ((await disclosure.getAttribute('open')) === null) await summary.press('Enter');
  await expect(disclosure).toHaveAttribute('open', '');
}

export async function expectDisplayOnlyPricing(page: Page) {
  const pricing = page.getByTestId('pricing-page-ready');
  await expect(pricing.getByTestId('pricing-checkout-closed')).toBeVisible();
  await Promise.all(
    ['free', 'standard', 'family', 'business'].map(plan =>
      expect(pricing.getByTestId(`plan-card-${plan}`)).toBeVisible()
    )
  );
  await expect(pricing.getByTestId('pricing-office-contact')).toHaveAttribute('href', /^tel:/);
  await expect(pricing.getByTestId(/^plan-cta-/)).toHaveCount(0);
  await expect(pricing.getByTestId('pricing-precheckout-confirmation')).toHaveCount(0);
  await expect(pricing.getByTestId('pricing-otp-step')).toHaveCount(0);
  await expect(page.locator('script[src*="paddle.com"], iframe[src*="paddle.com"]')).toHaveCount(0);
  await expect(pricing.locator('a[href*="/register"], a[href*="/sign-up"]')).toHaveCount(0);
}
