import { PRIOR_PAID_CSV_HEADER } from '@interdomestik/domain-membership-billing/member-import/prior-paid-format';
import type { Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import mk from '../../src/messages/mk/sponsors.json';
import sq from '../../src/messages/sq/sponsors.json';
import { runSequentially } from '../utils/run-sequentially';
import { dismissCookies } from './acq3b-ui.fixture';
import { check, SCREEN } from './staff-member-import-check.fixture';
import { region } from './staff-member-import-refusal.fixture';
import { committedEffects, expect, test } from './wp18-member-import.fixture';

const row = 'Invented,Member,one@example.test,individual,,,sample-proof,2040-12-31,sq';
const sheet = (...rows: string[]) => ({
  name: 'format.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from([PRIOR_PAID_CSV_HEADER, ...rows].join('\r\n')),
});
const faulty = sheet(row, row.replace('one@', 'two@').replace('2040-12-31', 'tomorrow'), row);
const clean = sheet(row);

const catalogs = { sq: sq.sponsors.memberImportTemplate, mk: mk.sponsors.memberImportTemplate };

async function expectFormatOnly(
  page: Page,
  testId: 'staff-import-blocked' | 'staff-import-format-checked'
) {
  const screen = region(page);
  const card = screen.getByTestId(testId);
  await expect(card.getByRole('heading', { level: 2 })).toBeFocused();
  await expect(screen.getByTestId('staff-import-submit')).toHaveCount(0);
  await expect(screen.getByTestId('staff-import-eligible')).toHaveCount(0);
  await expect(card.getByRole('checkbox')).toHaveCount(0);
  await expect(card).not.toContainText(
    /Invented|one@example\.test|two@example\.test|sample-proof|tomorrow/u
  );
  return card;
}

/** The choose, faulty and clean states at both widths. Starts and ends on the choose card. */
async function takePictures(page: Page, locale: keyof typeof catalogs, out: string) {
  await mkdir(out, { recursive: true });
  await dismissCookies(page);
  await runSequentially([390, 1440], async width => {
    await page.setViewportSize({ width, height: 900 });
    const picture = async (state: 'choose' | 'faulty' | 'clean') => {
      // From the top, so that the fixed menu stands where a person sees it.
      await page.evaluate(() => globalThis.scrollTo(0, 0));
      await page.screenshot({
        path: path.join(out, `${state}-${locale}-${width}.png`),
        fullPage: true,
      });
    };
    const template = region(page).getByTestId('staff-import-template');
    await template.locator('summary').click();
    await expect(template.getByTestId('staff-import-nine-header')).toBeVisible();
    await picture('choose');
    await check(page, faulty);
    const blocked = await expectFormatOnly(page, 'staff-import-blocked');
    await picture('faulty');
    await blocked.getByTestId('staff-import-choose-other').click();
    await check(page, clean);
    const checked = await expectFormatOnly(page, 'staff-import-format-checked');
    await picture('clean');
    await checked.getByTestId('staff-import-choose-other').click();
  });
}

export function staffImportNineCases() {
  test('shows all faulty nine-column lines and checks the replacement in format-only mode', async ({
    openAs,
    tenant,
  }) => {
    const page = await openAs('staff', SCREEN);
    const t = catalogs[tenant === 'mk' ? 'mk' : 'sq'];
    const before = await committedEffects();
    await check(page, faulty);
    const blocked = await expectFormatOnly(page, 'staff-import-blocked');
    const lines = blocked.getByTestId('staff-import-issue-line');
    await expect(lines).toHaveText([/ 2$/u, / 3$/u, / 4$/u]);
    await runSequentially([0, 2], index =>
      expect(lines.nth(index).locator('..').getByRole('listitem')).toHaveText(
        `email: ${t.errors.duplicate}`
      )
    );
    await expect(lines.nth(1).locator('..').getByRole('listitem')).toHaveText(
      `paid_until: ${t.errors.field}`
    );
    await expect(blocked).toContainText(t.check.invalid.replace('{count}', '3'));
    expect(await committedEffects()).toEqual(before);

    await blocked.getByTestId('staff-import-choose-other').click();
    const picker = region(page).locator('input[type="file"]');
    await expect(
      region(page).getByTestId('staff-import-choose').getByRole('heading', { level: 2 })
    ).toBeFocused();
    await expect(picker).toHaveValue('');
    await check(page, clean);
    const checked = await expectFormatOnly(page, 'staff-import-format-checked');
    await expect(checked).toContainText(
      t.check.valid.replace('{version}', '2').replace('{count}', '1')
    );
    await expect(checked).toContainText(t.page.guard);
    expect(await committedEffects()).toEqual(before);

    // Part of this case: the managed run refuses a skipped case and one outside its inventory.
    const out = process.env.VIS_OUT;
    if (!out) return;
    await checked.getByTestId('staff-import-choose-other').click();
    await takePictures(page, tenant === 'mk' ? 'mk' : 'sq', out);
    expect(await committedEffects()).toEqual(before);
  });
}
