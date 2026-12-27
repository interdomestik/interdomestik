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
