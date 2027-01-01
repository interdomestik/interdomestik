import { region } from './staff-member-import-refusal.fixture';
import { check, confirm, SCREEN } from './staff-member-import-check.fixture';
import { committedEffects, expect, syntheticSheet, test } from './wp18-member-import.fixture';

export function staffImportV1Cases() {
  test('previews without a write, then records one self-verified submission', async ({
    openAs,
    tenant,
  }) => {
    const page = await openAs('staff', SCREEN);
    await expect(page.getByTestId('staff-page-ready').filter({ visible: true })).toHaveCount(1);
    await expect(page.getByTestId('staff-member-import-page')).toHaveCount(1);
    await expect(region(page).getByTestId('staff-import-history-empty')).toBeVisible();
    const before = await committedEffects();
    await check(page, syntheticSheet(tenant, 0, 6));
    const summary = region(page).getByTestId('staff-import-eligible');
    await expect(summary.getByRole('heading', { level: 2 })).toBeFocused();
    await expect(summary.getByRole('row')).toHaveCount(3);
    // One card at a time: no file field stands beside a checked list.
    await expect(region(page).locator('input[type="file"]')).toHaveCount(0);
    await expect(region(page).getByTestId('staff-import-submit')).toBeDisabled();
    expect(await committedEffects()).toEqual(before);

    await confirm(page);
    await expect(region(page).getByTestId('staff-import-result-recorded')).toBeVisible();
    await expect(region(page).getByTestId('staff-import-history-row')).toHaveCount(2);
    await expect(page.locator('body')).not.toContainText('example.test');
    expect(await committedEffects()).toEqual({
      ...before,
      lists: before.lists + 2,
      rows: before.rows + 2,
      seats: before.seats + 1,
      receipts: before.receipts + 2,
      audits: before.audits + 2,
    });
    await page.reload();
    await expect(region(page).getByTestId('staff-import-history-row')).toHaveCount(2);
  });

  // WP-09: "Uploading the same sheet twice writes nothing the second time."
  test('recognizes the same sheet when it is uploaded again, and writes nothing', async ({
    openAs,
    tenant,
  }) => {
    const page = await openAs('staff', SCREEN);
    const before = await committedEffects();
    await check(page, syntheticSheet(tenant, 0, 6));
    await expect(region(page).getByTestId('staff-import-result-existing')).toBeVisible();
    await expect(region(page).getByTestId('staff-import-submit')).toHaveCount(0);
    expect(await committedEffects()).toEqual(before);
  });

  // WP-09: "A person who appears in two lists is reported before anything is written."
  test('reports a person of an earlier list before anything is written', async ({
    openAs,
    tenant,
  }) => {
    const page = await openAs('staff', SCREEN);
    const before = await committedEffects();
    // The first person stands in the recorded list of two; this sheet is another list.
    await check(page, syntheticSheet(tenant, 0, 2));
    await expect(region(page).getByTestId('staff-import-result-conflict')).toBeVisible();
    await expect(region(page).getByTestId('staff-import-submit')).toHaveCount(0);
    expect(await committedEffects()).toEqual(before);
  });

  // WP-09: "A faulty row is shown before anything is written."
  test('shows each faulty row by its line and offers no submission', async ({ openAs, tenant }) => {
    const page = await openAs('staff', SCREEN);
    const before = await committedEffects();
    const sheet = syntheticSheet(tenant, 1, 2, 2);
    const lines = sheet.buffer.toString('utf8').split('\r\n');
    lines[1] = lines[1].replace('2040-12-31', '31/12/2040');
    await check(page, { ...sheet, buffer: Buffer.from(lines.join('\r\n')) });
    const blocked = region(page).getByTestId('staff-import-blocked');
    await expect(blocked.getByTestId('staff-import-issue-line')).toHaveText([/ 2$/u, / 4$/u]);
    await expect(region(page).getByTestId('staff-import-submit')).toHaveCount(0);
    expect(await committedEffects()).toEqual(before);
  });
}
