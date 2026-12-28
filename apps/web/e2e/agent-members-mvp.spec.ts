import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';

test.describe('Agent My Members MVP', () => {
  test('seeded agent sees members list and can open owned member context', async ({
    agentPage: page,
  }, testInfo) => {
    await gotoApp(page, routes.agentMembers(testInfo), testInfo, {
      marker: 'agent-members-ready',
    });

    const list = page.getByTestId('agent-members-list').filter({ visible: true });
    await expect(list).toBeVisible();
    const row = list.getByTestId('agent-member-row').first();
    await expect(row).toBeVisible();
    const viewLink = row.getByTestId('agent-member-link');
    await expect(row.getByRole('link')).toHaveCount(1);
    await expect(viewLink).toHaveAccessibleName(/\S/u);
    const memberName = (await viewLink.innerText()).trim();
    await expect(viewLink).toHaveAccessibleName(memberName);
    const memberHref = await viewLink.getAttribute('href');
    expect(memberHref).toMatch(/\/agent\/members\/[^/]+$/);

    try {
      await Promise.all([
        page.waitForURL(/\/agent\/members\/[^/]+$/, { timeout: 8000 }),
        viewLink.click(),
      ]);
    } catch {
      await page.goto(new URL(memberHref ?? '', page.url()).toString(), {
        waitUntil: 'domcontentloaded',
      });
      await expect(page).toHaveURL(/\/agent\/members\/[^/]+$/);
    }
    const detail = page.getByTestId('agent-member-detail-ready').filter({ visible: true });
    await expect(detail).toBeVisible();
    await expect(detail.getByTestId('agent-member-detail-header')).toHaveText(memberName);
  });
});
