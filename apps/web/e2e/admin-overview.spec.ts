import { expect, test } from './fixtures/auth.fixture';
import { routes } from './routes';
import { gotoApp } from './utils/navigation';

test.describe('Admin Overview MVP', () => {
  test('seeded admin sees overview KPIs and non-zero activity', async ({
    adminPage: page,
  }, testInfo) => {
    await gotoApp(page, routes.admin(testInfo), testInfo, {
      marker: 'admin-page-ready',
    });

    await expect(page.getByTestId('admin-page-ready').filter({ visible: true })).toBeVisible();
    const summary = page.getByTestId('admin-home-summary');
    await expect(summary).not.toHaveAttribute('open', '');
    await summary.locator('summary').click();
    const overview = page.getByTestId('admin-overview-kpis').filter({ visible: true });
    await expect(overview).toHaveCount(1);
    await expect(overview).toBeVisible();

    const kpiCards = [
      overview.getByTestId('admin-overview-kpi-members'),
      overview.getByTestId('admin-overview-kpi-agents'),
      overview.getByTestId('admin-overview-kpi-active-claims'),
      overview.getByTestId('admin-overview-kpi-updated-24h'),
    ];

    for (const card of kpiCards) {
      await expect(card).toHaveCount(1);
      await expect(card).toBeVisible();
    }
    await expect(kpiCards[0].locator('p').last()).toHaveCSS('font-variant-numeric', 'tabular-nums');

    const values = await Promise.all(
      kpiCards.map(async card => {
        const text = await card.innerText();
        const match = text.match(/\d+/);
        return Number(match?.[0] ?? 0);
      })
    );

    expect(values.some(value => value > 0)).toBeTruthy();
  });
});
