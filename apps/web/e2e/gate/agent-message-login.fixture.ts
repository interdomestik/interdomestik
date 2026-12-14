import { expect, type Page, type TestInfo } from '@playwright/test';
import { credsFor } from '../fixtures/auth-users';
import { getProjectUrlInfo, ipForRole } from '../fixtures/auth.project';

export async function signInFixtureAgent(
  page: Page,
  info: TestInfo,
  email: string,
  agentId: string
) {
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
