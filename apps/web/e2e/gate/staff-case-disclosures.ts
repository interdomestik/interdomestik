import { expect, type Locator } from '@playwright/test';

export async function openStaffCaseRow(target: Locator, open = true) {
  const row = target
    .locator('xpath=ancestor::details[@data-case-disclosure][1]')
    .filter({ visible: true });
  await expect(row).toHaveCount(1);
  if (((await row.getAttribute('open')) !== null) !== open) {
    await row.locator(':scope > summary').click();
  }
  await expect(row).toHaveJSProperty('open', open);
}
