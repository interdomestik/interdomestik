import { dbAdmin } from '@interdomestik/database';
import { expect, type Locator, type Page } from '@playwright/test';
import {
  collectedCash,
  publishFixtureSaleOffer,
} from '../../../../packages/database/test/sale-offer.fixture';

/**
 * The agent takes cash for an open lead drawer: choose the plan that is on offer today, then
 * confirm it. The offer needs a rate checked today, so a run that passes midnight renews it. Kosovo
 * sees the euro amount alone, North Macedonia the list price and the denar amount.
 */
export async function payCashWithOffer(
  page: Page,
  drawer: Locator,
  { tenantId, label }: { tenantId: string; label: string }
): Promise<void> {
  const offer = await publishFixtureSaleOffer(dbAdmin.$client, tenantId);
  await drawer.getByTestId('pay-cash-button').click();
  const confirmation = page.getByTestId('lead-cash-confirmation');
  await confirmation.getByRole('combobox').selectOption({ index: 1 });
  const accepted = confirmation.locator('p[aria-live="polite"]');
  await expect(accepted).toContainText('€');
  if (collectedCash(offer).currency === 'EUR') await expect(accepted).not.toContainText('MKD');
  else await expect(accepted).toContainText('MKD');
  await confirmation.getByRole('button', { name: label, exact: true }).click();
  await expect(confirmation).toBeHidden({ timeout: 20_000 });
}
