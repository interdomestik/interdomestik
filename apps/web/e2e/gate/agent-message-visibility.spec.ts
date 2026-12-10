import type { Browser, Page, TestInfo } from '@playwright/test';
import { expect, test } from '../fixtures/auth.fixture';
import { credsFor } from '../fixtures/auth-users';
import { getProjectUrlInfo, ipForRole } from '../fixtures/auth.project';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { withAgentMessageFixture } from './agent-message-visibility.fixture';

async function signInFixtureAgent(page: Page, info: TestInfo, email: string, agentId: string) {
  const { origin } = getProjectUrlInfo(info, null);
  await page.context().clearCookies();
  const login = await page.request.post(`${origin}/api/auth/sign-in/email`, {
    data: {
      email,
      password: credsFor('agent', info.project.name.includes('mk') ? 'mk' : 'ks').password,
    },
    headers: {
      Origin: origin,
      'x-forwarded-for': ipForRole('agent'),
      ...info.project.use.extraHTTPHeaders,
    },
  });
  expect(login.ok()).toBeTruthy();
  expect((await login.json()).user.id).toBe(agentId);
}

// Isolated, cookie-less browser context: selected agent paths must be denied before streaming.
async function assertAnonymousSelectedPathsDenied(
  browser: Browser,
  info: TestInfo,
  memberId: string
) {
  const { origin } = getProjectUrlInfo(info, null);
  const locale = routes.getLocale(info);
  const id = encodeURIComponent(memberId);
  const context = await browser.newContext({
    baseURL: info.project.use.baseURL,
    extraHTTPHeaders: info.project.use.extraHTTPHeaders,
    storageState: { cookies: [], origins: [] },
  });
  try {
    for (const path of [
      `/${locale}/agent/claims`,
      `/${locale}/agent/workspace/claims`,
      `/${locale}/agent/clients/${id}`,
      `/${locale}/agent/members/${id}`,
    ]) {
      const response = await context.request.get(`${origin}${path}`, { maxRedirects: 0 });
      expect(response.status(), path).toBe(307);
      expect(response.headers()['x-auth-guard'], path).toBe('middleware-redirect');
      const location = response.headers()['location'];
      expect(location, path).toBeTruthy();
      expect(new URL(location, origin).pathname, path).toBe(routes.login(info));
    }
  } finally {
    await context.close();
  }
}

// Owner decision 2026-12-08: the agent portal has no claim views (ACT-04 deny-by-default;
// attribution never grants claim access, IDA-CRM-007). The fixture's 105 attributed claims and
// their public and internal messages must not reach any agent page.
async function expectNoFixtureClaimData(page: Page, claimIds: readonly string[], label: string) {
  const html = await page.content();
  expect(html.includes('S1 '), `${label} claim message content`).toBe(false);
  expect(
    claimIds.filter(id => html.includes(id)),
    `${label} claim ids or titles`
  ).toEqual([]);
  for (const testId of ['agent-claims-page', 'agent-claims-pro-page', 'messaging-panel']) {
    await expect(page.getByTestId(testId), `${label} ${testId}`).toHaveCount(0);
  }
  await expect(page.locator('a[href*="/claims"]'), `${label} claim links`).toHaveCount(0);
}

test.describe('Agent portal claim absence', () => {
  // This spec verifies its own synthetic login; it never consumes cached gate identities.
  test.use({ storageState: { cookies: [], origins: [] } });

  test('attributed claims and messages reach no agent page', async ({
    page: agentPage,
    browser,
  }, info) => {
    test.setTimeout(180_000);
    await withAgentMessageFixture(
      info.project.name,
      async ({ agentId, email, claimIds, memberId }) => {
        await assertAnonymousSelectedPathsDenied(browser, info, memberId);
        await signInFixtureAgent(agentPage, info, email, agentId);
        const locale = routes.getLocale(info);
        const workspace = routes.agentWorkspace(info);
        for (const path of [
          `/${locale}/agent/claims`,
          routes.agentWorkspaceClaims(info),
          `${routes.agentWorkspaceClaims(info)}?claimId=${encodeURIComponent(claimIds[0])}`,
          `${routes.agentWorkspaceClaims(info)}?selected=${encodeURIComponent(claimIds[104])}`,
        ]) {
          await gotoApp(agentPage, path, info, { marker: 'agent-pro-shell' });
          await expect(agentPage, path).toHaveURL(
            url => url.pathname === workspace && url.search === ''
          );
          await expectNoFixtureClaimData(agentPage, claimIds, path);
        }
        for (const path of [
          routes.agentMemberDetail(memberId, info),
          `/${locale}/agent/clients/${encodeURIComponent(memberId)}`,
        ]) {
          await gotoApp(agentPage, path, info, { marker: 'agent-member-detail-ready' });
          await expectNoFixtureClaimData(agentPage, claimIds, path);
          const html = await agentPage.content();
          for (const note of [
            'S8 staff authored public note',
            'S8 pinned internal old note',
            'S8 recent public note',
          ]) {
            expect(html, path).not.toContain(note);
          }
        }
        await gotoApp(agentPage, routes.agentMembers(info), info, {
          marker: 'agent-members-ready',
        });
        await expectNoFixtureClaimData(agentPage, claimIds, 'agent members');
      }
    );
  });
});
