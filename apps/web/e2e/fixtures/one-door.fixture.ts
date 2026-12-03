import { E2E_PASSWORD, E2E_USER_IDS, E2E_USERS, type E2EUserKey } from '@interdomestik/database';
import { test as base, expect, type Page, type TestInfo } from '@playwright/test';
import { resolvePlaywrightNetwork } from '../../playwright-network';
import { waitForTestSignal } from '../gate/signal-wait.fixture';
import { gotoApp } from '../utils/navigation';
import { requireDoorActor } from './one-door-data.fixture';
import { sessionWriteHeaders } from './session-write-headers';

export function doorLocation(info: TestInfo, secure = false): { origin: string; locale: string } {
  const baseUrl = new URL(info.project.use.baseURL?.toString() ?? 'http://localhost:3000');
  const host = secure ? `ida.localhost:${resolvePlaywrightNetwork().PORT}` : process.env.IDA_HOST;
  if (!host) throw new Error('One-door proof requires a configured IDA host');
  const door = new URL(host.includes('://') ? host : `${baseUrl.protocol}//${host}`);
  return { origin: door.origin, locale: baseUrl.pathname.split('/').find(Boolean) ?? 'en' };
}

export const test = base.extend<{
  secureDoor: boolean;
  door: { page: Page; origin: string; locale: string };
}>({
  secureDoor: [false, { option: true }],
  door: async ({ browser, secureDoor }, use, info) => {
    const { origin, locale } = doorLocation(info, secureDoor);
    const context = await browser.newContext({
      baseURL: origin,
      extraHTTPHeaders: {},
      storageState: { cookies: [], origins: [] },
      ignoreHTTPSErrors: true,
    });
    // Cookie consent is a privacy preference, not tenant authority; seeding it keeps the
    // banner from covering door controls while every authority input stays empty.
    await context.addCookies([{ name: 'cookie_consent', value: 'accepted', url: origin }]);
    await context.addInitScript(() => {
      window.localStorage.setItem('interdomestik_cookie_consent_v1', 'accepted');
    });
    try {
      const page = await context.newPage();
      await use({ page, origin, locale });
    } finally {
      await context.close();
    }
  },
});
export { expect };

// Chromium resolves the secure *.localhost origin even when the Node resolver does not.
export async function requestFromDoor(page: Page, url: string, json?: object) {
  const response = await page.evaluate(
    async ({ url, json }) => {
      if (new URL(url).origin !== window.location.origin) throw new Error('Wrong door origin');
      const response = await fetch(url, {
        redirect: 'manual',
        ...(json && {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(json),
        }),
      });
      return {
        status: response.status,
        contentType: response.headers.get('content-type'),
        body: Array.from(new Uint8Array(await response.arrayBuffer())),
      };
    },
    { url, json }
  );
  return { ...response, body: Buffer.from(response.body) };
}

export async function loginAtDoor(
  page: Page,
  origin: string,
  locale: string,
  actor: E2EUserKey,
  info: TestInfo
): Promise<void> {
  const expected = await requireDoorActor(actor);
  await gotoApp(page, `/${locale}/login`, info, {
    baseURL: origin,
    marker: 'auth-ready',
  });
  // Prove the client form is hydrated before typing, so React state owns the filled values.
  // A pre-hydration click is a no-op, so retry the toggle until React handles it.
  const password = page.getByTestId('login-password');
  const visibility = password.locator('..').getByRole('button');
  await expect(async () => {
    if ((await password.getAttribute('type')) !== 'text') await visibility.click();
    await expect(password).toHaveAttribute('type', 'text', { timeout: 1_000 });
  }).toPass();
  await visibility.click();
  await expect(password).toHaveAttribute('type', 'password');
  await page.getByTestId('login-email').fill(E2E_USERS[actor].email);
  await password.fill(E2E_PASSWORD);
  await expect(page.getByTestId('login-email')).toHaveValue(E2E_USERS[actor].email);
  await waitForTestSignal(info, 'Complete one-door sign-in', async remaining => {
    const [signIn] = await Promise.all([
      page.waitForResponse(
        res =>
          new URL(res.url()).pathname === '/api/auth/sign-in/email' &&
          res.request().method() === 'POST',
        { timeout: remaining() }
      ),
      page.getByTestId('login-submit').click({ timeout: remaining() }),
    ]);
    expect(signIn.status()).toBe(200);
    // Let the form's redirect settle before the caller navigates and prove the resulting session.
    await page.waitForURL(url => !/\/login\/?$/.test(url.pathname), {
      waitUntil: 'load',
      timeout: remaining(),
    });
    if (expected.role === 'branch_manager') {
      // The overview streams a redirect to the assigned branch after the initial navigation.
      // React's streaming container can hold a hidden copy outside the shell; assert the shell's own title.
      await expect(
        page.getByTestId('role-shell').getByTestId('branch-dashboard-title')
      ).toBeVisible();
    }
    const url = `${origin}/api/auth/get-session`;
    const session = await (async () => {
      if (new URL(origin).hostname === 'ida.localhost') {
        const response = await requestFromDoor(page, url);
        expect(response.status).toBe(200);
        return JSON.parse(response.body.toString('utf8'));
      }
      const response = await page.request.get(url, { timeout: remaining() });
      expect(response.status()).toBe(200);
      return response.json();
    })();
    expect(session?.user?.id).toBe(E2E_USER_IDS[actor]);
    expect(session.user).toMatchObject({
      id: expected.id,
      tenantId: expected.tenantId,
      role: expected.role,
    });
    expect(session.user.branchId ?? null).toBe(expected.branchId);
    expect(new URL(page.url()).origin).toBe(origin);
  });
}

export function directDoorUpload(
  page: Page,
  origin: string,
  claimId: string,
  name: string,
  bytes: Buffer,
  headers: Record<string, string> = {}
) {
  return page.request.post(`${origin}/api/claims/evidence-upload`, {
    headers: { ...sessionWriteHeaders(origin), ...headers },
    maxRedirects: 0,
    multipart: {
      claimId,
      category: 'evidence',
      locale: 'en',
      file: { name, mimeType: 'message/rfc822', buffer: bytes },
    },
  });
}

export async function fillBusinessIntake(page: Page, email: string): Promise<void> {
  await page.locator('[name="firstName"]').fill('Door');
  await page.locator('[name="lastName"]').fill('Test');
  await page.locator('[name="companyName"]').fill('One Door Test');
  await page.locator('[name="email"]').fill(email);
  await page.locator('[name="phone"]').fill('+38970123456');
  await page.locator('[name="teamSize"]').selectOption('1-10');
  await page.locator('[name="consent"]').check();
}
