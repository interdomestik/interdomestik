import { runSequentially } from '../utils/run-sequentially';
import { dropWriteAnswer } from './held-answer.fixture';
import {
  expectFirstCheckRefusedAfterAccountChange,
  isAction,
  region,
} from './staff-member-import-refusal.fixture';
import { switchAccountAndReopenImport } from './staff-member-import-switch.fixture';
import { check, confirm, SCREEN } from './staff-member-import-check.fixture';
import { committedEffects, expect, syntheticSheet, test } from './wp18-member-import.fixture';

export function staffImportRecoveryCases() {
  test('recovers a lost acknowledgement by checking the outcome, with no second write', async ({
    openAs,
    tenant,
  }, info) => {
    const page = await openAs('staff', SCREEN);
    await check(page, syntheticSheet(tenant, 1));
    await region(page).getByTestId('staff-import-eligible').waitFor();
    const before = await committedEffects();
    const unknown = region(page).getByTestId('staff-import-result-unknown');
    await dropWriteAnswer(page, info, 'Record the submission and drop its answer', {
      matches: route => isAction(route.request()),
      submit: () => confirm(page),
      expectMessage: () => expect(unknown).toBeVisible(),
    });
    await expect(region(page).locator('input[type="file"]')).toHaveCount(0);
    // The lost answer belongs to exactly one committed submission.
    const committed = await committedEffects();
    expect(committed).toEqual({
      ...before,
      lists: before.lists + 1,
      rows: before.rows + 1,
      receipts: before.receipts + 1,
      audits: before.audits + 1,
    });
    await unknown.getByTestId('staff-import-check-outcome').click();
    await expect(region(page).getByTestId('staff-import-result-recorded')).toBeVisible();
    expect(await committedEffects()).toEqual(committed);
  });

  test('leaves no chosen file visible when another person signs in', async ({ openAs, tenant }) => {
    const peer = await openAs('peer', SCREEN);
    const page = await openAs('staff', SCREEN);
    await page.bringToFront();
    const before = await committedEffects();
    const sheet = syntheticSheet(tenant, 2);
    const picker = region(page).locator('input[type="file"]');
    await expect(region(page).getByTestId('staff-import-check')).toBeEnabled();
    await picker.setInputFiles(sheet);
    await expect(picker).toHaveValue(/synthetic\.csv$/u);
    const chosen = region(page).getByTestId('staff-import-chosen-file');
    await expect(chosen).toBeVisible();
    await expect(chosen).toContainText(sheet.name);
    await expect(region(page).getByTestId('staff-import-history-row').first()).toBeVisible();
    await switchAccountAndReopenImport(page, peer, sheet.name);
    expect(await committedEffects()).toEqual(before);
  });

  test('forgets one person when another signs in under the open screen', async ({
    openAs,
    tenant,
  }) => {
    const peer = await openAs('peer', SCREEN);
    const page = await openAs('staff', SCREEN);
    await page.bringToFront();
    const before = await committedEffects();
    const sheet = syntheticSheet(tenant, 2);
    await expect(region(page).getByTestId('staff-import-history-row').first()).toBeVisible();
    await check(page, sheet);
    await expect(region(page).getByTestId('staff-import-eligible')).toBeVisible();
    await switchAccountAndReopenImport(page, peer, sheet.name);
    expect(await committedEffects()).toEqual(before);
  });

  test('refuses the first check after an account change without a tab signal', async ({
    openAs,
    tenant,
  }) => {
    const peer = await openAs('peer', SCREEN);
    const before = await committedEffects();
    const page = await openAs('staff', SCREEN);
    const sheet = syntheticSheet(tenant, 2);
    await expectFirstCheckRefusedAfterAccountChange(page, peer, sheet, before);
  });

  for (const width of [320, 390, 1440]) {
    test(`fits ${width} px with full-size targets and one focus path`, async ({
      openAs,
      tenant,
    }) => {
      const page = await openAs('staff', SCREEN);
      await page.setViewportSize({ width, height: 900 });
      const fits = async () => {
        const overflow = await page.evaluate(() => {
          const { scrollWidth, clientWidth } = document.documentElement;
          return scrollWidth - clientWidth;
        });
        expect(overflow).toBeLessThanOrEqual(0);
        const controls = await region(page).getByRole('button').all();
        await runSequentially(controls, async control => {
          const box = await control.boundingBox();
          expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
        });
      };
      await expect(region(page).getByTestId('staff-import-check')).toBeEnabled();
      await fits();
      await region(page).getByTestId('staff-import-template').locator('summary').click();
      await region(page).getByTestId('staff-import-check').press('Enter');
      await expect(region(page).locator('input[type="file"]')).toBeFocused();
      await check(page, syntheticSheet(tenant, 2));
      const summary = region(page).getByTestId('staff-import-eligible');
      await expect(summary.getByRole('heading', { level: 2 })).toBeFocused();
      await fits();
    });
  }
}
