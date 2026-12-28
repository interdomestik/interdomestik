import { E2E_PASSWORD, E2E_USERS } from '@interdomestik/database';
import { expect, test } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';

async function performAgentLogin(
  page: import('@playwright/test').Page,
  testInfo: import('@playwright/test').TestInfo
) {
  const baseUrl = testInfo.project.use.baseURL?.toString() ?? '';
  const origin = new URL(baseUrl).origin;
  const loginURL = `${origin}/api/auth/sign-in/email`;
  const agent = testInfo.project.name.includes('mk') ? E2E_USERS.MK_AGENT : E2E_USERS.KS_AGENT;

  const res = await page.request.post(loginURL, {
    data: { email: agent.email, password: E2E_PASSWORD },
    headers: {
      Origin: origin,
      Referer: `${origin}/login`,
      'x-forwarded-for': '127.0.0.1',
    },
  });

  if (!res.ok()) {
    const text = await res.text();
    throw new Error(`API login failed for ${agent.email}: ${res.status()} ${text}`);
  }
}

test.describe('C1: Clarity Hardening - No Mixed Surfaces', () => {
  test('Agent: /agent renders dashboard', async ({ page }, testInfo) => {
    await performAgentLogin(page, testInfo);

    const locale = routes.getLocale(testInfo);
    await gotoApp(page, `/${locale}/agent`, testInfo, { marker: 'dashboard-page-ready' });
    await expect(page).toHaveURL(new RegExp(`/${locale}/agent$`));

    const more = page.getByTestId('agent-home-more').filter({ visible: true });
    await more.locator('> summary').click();
    await expect(more).toHaveJSProperty('open', true);
    // Dashboard usually doesn't have the generic "portal-surface-indicator" if it's the rich dashboard
    // But we can check for dashboard specific elements
    await expect(
      page.getByTestId('dashboard-page-ready').getByTestId('agent-branch-context')
    ).toBeVisible(); // Or any dashboard element

    const leaderboard = more.locator('details#agent-leaderboard');
    const card = leaderboard.locator(':scope > [data-slot="card"]');
    await expect(leaderboard).toHaveJSProperty('open', false);
    await expect(card).toHaveCount(0);

    await leaderboard.locator(':scope > summary').click();
    await expect(leaderboard).toHaveJSProperty('open', true);
    await expect(card).toBeVisible();

    const panel = card.getByRole('tabpanel');
    const earnings = panel.getByText(/^€-?\d+\.\d{2}$/).first();
    const empty = panel.locator(':scope > p').filter({ hasText: /\S/ });
    await expect(earnings.or(empty)).toBeVisible();
    await expect(panel.getByRole('alert')).toHaveCount(0);

    await expect(more.locator('#agent-verification')).toBeVisible();
    const { scrollWidth, clientWidth, verificationRight, moreRight } = await more.evaluate(el => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      verificationRight: el.querySelector('#agent-verification')?.getBoundingClientRect().right,
      moreRight: el.getBoundingClientRect().right,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    expect(verificationRight).toBeLessThanOrEqual(moreRight);
  });

  test('Agent: canonical route has no legacy banner', async ({ page }, testInfo) => {
    await performAgentLogin(page, testInfo);

    const locale = routes.getLocale(testInfo);
    await gotoApp(page, `/${locale}/agent`, testInfo, { marker: 'dashboard-page-ready' });
    await expect(page.getByTestId('legacy-banner')).toHaveCount(0);
  });
});
