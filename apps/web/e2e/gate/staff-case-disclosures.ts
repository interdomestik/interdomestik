import { expect, type Locator } from '@playwright/test';
import { runSequentially } from '../utils/run-sequentially';

export async function openStaffCaseRow(target: Locator, open = true) {
  const outer = target
    .locator('xpath=ancestor::details[@data-case-disclosure][last()]')
    .filter({ visible: true });
  await expect(outer).toHaveCount(1);
  const content = target.and(outer.locator('*'));
  const rows = open
    ? await content.locator('xpath=ancestor::details[@data-case-disclosure]').all()
    : [content.locator('xpath=ancestor::details[@data-case-disclosure][1]')];
  expect(rows.length).toBeGreaterThan(0);
  await runSequentially(rows, async row => {
    if (((await row.getAttribute('open')) !== null) !== open) {
      await row.locator(':scope > summary').click();
    }
    await expect(row).toHaveJSProperty('open', open);
  });
}
