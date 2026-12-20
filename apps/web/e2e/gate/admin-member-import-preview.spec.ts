import { db, e2eEmail, sql } from '@interdomestik/database';
import { expect, test } from '../fixtures/auth.fixture';
import { path as routePath } from '../fixtures/routes';
import { gotoApp } from '../utils/navigation';

const HEADER =
  'first_name,last_name,email,phone,preferred_language,source,company_agreement_reference,start_date,paid_through_date,payment_reference';
const row = (email: string, reference: string) =>
  `Test,Person,${email},,sq,direct,,2026-01-01,2099-12-31,${reference}`;

async function importRowCounts(): Promise<{ lists: number; rows: number }> {
  const result = await db.execute(sql`
    select
      (select count(*)::int from membership_import_lists) as lists,
      (select count(*)::int from membership_import_rows) as rows
  `);
  const records = (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows) as
    { lists: number; rows: number }[] | undefined;
  const counts = records?.[0];
  if (typeof counts?.lists !== 'number' || typeof counts.rows !== 'number') {
    throw new TypeError('Could not read the import table counts');
  }
  return { lists: counts.lists, rows: counts.rows };
}

test.describe('WP-18: member list import preview', () => {
  test('admin sees grouped format issues for a synthetic CSV and nothing is written', async ({
    page,
    loginAs,
  }, info) => {
    await loginAs('admin');
    const before = await importRowCounts();
    await gotoApp(page, routePath(info, '/admin/import'), info, { marker: 'member-import-page' });
    await expect(page.getByTestId('member-import-preview')).toBeVisible();
    // Next's route announcer is also an alert; look only inside the page's own region.
    const pageRegion = page.getByTestId('member-import-page');
    await expect(pageRegion.getByRole('alert')).toHaveCount(0);

    const sheet = [
      HEADER,
      row(e2eEmail('import-preview-first'), 'REF-1'),
      row('not-an-email', 'REF-2'),
      row(e2eEmail('import-preview-first'), 'REF-3'),
    ].join('\r\n');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'synthetic.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(sheet),
    });
    await page.getByTestId('member-import-submit').click();

    const heading = pageRegion.getByRole('heading', { level: 2 });
    await expect(heading).toBeFocused();
    const table = pageRegion.getByRole('table');
    await expect(table.getByRole('rowheader')).toHaveCount(2);
    await expect(table.getByRole('rowheader').first()).toContainText('3');
    await expect(table.getByRole('rowheader').nth(1)).toContainText('4');
    await expect(table.getByRole('listitem')).toHaveCount(2);

    // The result names lines and issue kinds only; it never echoes what was in the cells.
    const echoed = e2eEmail('import-preview-first');
    await expect(page.locator('body')).not.toContainText(echoed);
    await expect(page.locator('body')).not.toContainText(echoed.split('@')[1]);
    await expect(page.locator('body')).not.toContainText('not-an-email');

    // The file was held in memory only.
    expect(await importRowCounts()).toEqual(before);
  });

  test('admin sees a plain success for a valid sheet', async ({ page, loginAs }, info) => {
    await loginAs('admin');
    await gotoApp(page, routePath(info, '/admin/import'), info, { marker: 'member-import-page' });
    await page.locator('input[type="file"]').setInputFiles({
      name: 'valid.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from([HEADER, row(e2eEmail('import-preview-only'), 'REF-9')].join('\r\n')),
    });
    await page.getByTestId('member-import-submit').click();
    const pageRegion = page.getByTestId('member-import-page');
    await expect(pageRegion.getByRole('status')).toContainText('1');
    await expect(pageRegion.getByRole('table')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(e2eEmail('import-preview-only'));
    await expect(pageRegion.getByRole('heading', { level: 2 })).toBeFocused();
  });

  test('submitting without a file asks for one', async ({ page, loginAs }, info) => {
    await loginAs('admin');
    await gotoApp(page, routePath(info, '/admin/import'), info, { marker: 'member-import-page' });
    await page.getByTestId('member-import-submit').click();
    await expect(page.getByTestId('member-import-error')).toBeFocused();
  });

  for (const role of ['agent', 'staff', 'member', 'branch_manager'] as const) {
    test(`${role} cannot open the screen`, async ({ page, loginAs }, info) => {
      await loginAs(role);
      await gotoApp(page, routePath(info, '/admin/import'), info, { marker: 'not-found-page' });
      await expect(page.getByTestId('member-import-page')).toHaveCount(0);
      await expect(page.locator('input[type="file"]')).toHaveCount(0);
    });
  }
});
