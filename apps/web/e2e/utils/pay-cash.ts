import { dbAdmin } from '@interdomestik/database';
import { expect, type Locator, type Page } from '@playwright/test';
import { publishFixtureSaleOffer } from '../../../../packages/database/test/sale-offer.fixture';

/**
 * The agent takes cash for an open lead drawer: choose the plan that is on offer today, then
 * confirm it. The offer needs a rate checked today, so a run that passes midnight renews it.
 */
export async function payCashWithOffer(
  page: Page,
  drawer: Locator,
  { tenantId, label }: { tenantId: string; label: string }
): Promise<void> {
  await publishFixtureSaleOffer(dbAdmin.$client, tenantId);
  await drawer.getByTestId('pay-cash-button').click();
  const confirmation = page.getByTestId('lead-cash-confirmation');
  await confirmation.getByRole('combobox').selectOption({ index: 1 });
  await confirmation.getByRole('button', { name: label, exact: true }).click();
  await expect(confirmation).toBeHidden({ timeout: 20_000 });
}
