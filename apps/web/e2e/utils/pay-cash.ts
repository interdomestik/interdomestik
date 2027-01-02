import { dbAdmin } from '@interdomestik/database';
import { expect, type Locator, type Page } from '@playwright/test';
import {
  collectedCash,
  publishFixtureSaleOffer,
  type FixtureSaleOffer,
} from '../../../../packages/database/test/sale-offer.fixture';

export function prepareCashOffer(tenantId: string) {
  return publishFixtureSaleOffer(dbAdmin.$client, tenantId);
}

/**
 * The agent takes cash for an open lead drawer: choose the plan that is on offer today, then
 * confirm it. Concurrent flows can pass an offer prepared before they start.
 */
export async function payCashWithOffer(
  page: Page,
  drawer: Locator,
  options: { label: string } & ({ tenantId: string } | { offer: FixtureSaleOffer })
): Promise<void> {
  const offer = 'offer' in options ? options.offer : await prepareCashOffer(options.tenantId);
  await drawer.getByTestId('pay-cash-button').click();
  const confirmation = page.getByTestId('lead-cash-confirmation');
  await confirmation.getByRole('combobox').selectOption({ index: 1 });
  const accepted = confirmation.locator('p[aria-live="polite"]');
  await expect(accepted).toContainText('€');
  if (collectedCash(offer).currency === 'EUR') await expect(accepted).not.toContainText('MKD');
  else await expect(accepted).toContainText('MKD');
  await confirmation.getByRole('button', { name: options.label, exact: true }).click();
  await expect(confirmation).toBeHidden({ timeout: 20_000 });
}
