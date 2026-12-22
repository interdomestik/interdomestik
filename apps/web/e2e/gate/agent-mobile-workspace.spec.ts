import { expect, test } from '../fixtures/auth.fixture';
import { credsFor } from '../fixtures/auth-users';
import { getProjectUrlInfo, ipForRole } from '../fixtures/auth.project';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { withAgentMessageFixture } from './agent-message-visibility.fixture';

// Real synthetic session with attributed claims and public/internal messages (S8 fixture).
test.use({ viewport: { width: 390, height: 844 }, storageState: { cookies: [], origins: [] } });

test('mobile agent workspace offers no claim destination and reflows', async ({ page }, info) => {
  test.setTimeout(180_000);
  await withAgentMessageFixture(info.project.name, async fixture => {
    const { origin } = getProjectUrlInfo(info, null);
    const credentials = credsFor('agent', info.project.name.includes('mk') ? 'mk' : 'ks');
    const signedIn = await page.request.post(`${origin}/api/auth/sign-in/email`, {
      data: { email: fixture.email, password: credentials.password },
      headers: {
        Origin: origin,
        'x-forwarded-for': ipForRole('agent'),
        ...info.project.use.extraHTTPHeaders,
      },
    });
    expect(signedIn.ok()).toBe(true);
    expect((await signedIn.json()).user.id).toBe(fixture.agentId);

    // The former mobile case link lands on the workspace hub without the case query.
    const claimId = fixture.claimIds[0];
    await gotoApp(
      page,
      `${routes.agentWorkspaceClaims(info)}?claimId=${encodeURIComponent(claimId)}`,
      info,
      { marker: 'agent-pro-shell' }
    );
    await page.getByTestId('cookie-consent-decline').click();
    const workspace = routes.agentWorkspace(info);
    await expect(page).toHaveURL(url => url.pathname === workspace && url.search === '');
    await expect(page.getByTestId('workspace-card-claims')).toHaveCount(0);
    await expect(page.getByTestId('ops-drawer')).toHaveCount(0);

    const assertNoClaimContent = async () => {
      const html = await page.content();
      expect(html.includes('S1 '), 'claim message content').toBe(false);
      expect(fixture.claimIds.filter(id => html.includes(id))).toEqual([]);
    };
    const assertReflow = async () => {
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
        .toBe(true);
    };

    const nav = page.getByTestId('role-shell-bottom-nav');
    await expect(nav.locator('a[href*="/claims"]')).toHaveCount(0);
    const more = nav.getByRole('button');
    await more.click();
    const moreSheet = page.getByRole('dialog');
    await expect(moreSheet).toBeVisible();
    await expect(moreSheet.locator('a[href*="/claims"]')).toHaveCount(0);
    await expect(moreSheet.locator('a[href$="/agent/workspace"]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(moreSheet).toHaveCount(0);
    await expect(more).toBeFocused();

    for (const width of [390, 320, 360, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await assertReflow();
      for (const target of await nav.locator('a, button').all()) {
        const box = await target.boundingBox();
        expect(box?.width).toBeGreaterThanOrEqual(44);
        expect(box?.height).toBeGreaterThanOrEqual(44);
      }
    }
    await assertNoClaimContent();

    // Leaving and returning through history keeps the claim-free workspace.
    await page.setViewportSize({ width: 390, height: 844 });
    await nav.locator('a[href$="/agent/members"]').click();
    await expect(page).toHaveURL(url => url.pathname.endsWith('/agent/members'));
    await page.goBack();
    await expect(page).toHaveURL(url => url.pathname === workspace && url.search === '');
    // The router can keep the page it left in the document, hidden, so only the visible one counts.
    await expect(page.getByTestId('agent-pro-shell').filter({ visible: true })).toHaveCount(1);
    await assertNoClaimContent();
  });
});
