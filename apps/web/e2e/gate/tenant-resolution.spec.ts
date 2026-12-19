import { expect, test } from '@playwright/test';
import { e2eDoorHost } from '../fixtures/door-host';
import { gotoApp } from '../utils/navigation';

function projectInfo(baseURL: string | undefined): {
  origin: string;
  locale: string;
  host: string;
} {
  const url = new URL(baseURL ?? 'http://127.0.0.1:3000/en');
  const firstSegment = url.pathname.split('/').find(Boolean) ?? 'en';
  const locale = /^(sq|mk|en)$/i.test(firstSegment) ? firstSegment.toLowerCase() : 'en';
  return { origin: url.origin, locale, host: url.hostname };
}

function neutralProjectURL(baseURL: string | undefined): URL {
  const url = new URL(projectInfo(baseURL).origin);
  url.hostname = '127.0.0.1';
  return url;
}

test.describe('Tenant resolution contract', () => {
  // Ensure no project-level storage state (cookies) interferes with tenant resolution logic.
  test.use({ storageState: { cookies: [], origins: [] } });

  test('Door login shows no chooser', async ({ page }, testInfo) => {
    const { origin, locale } = projectInfo(testInfo.project.use.baseURL?.toString());

    await gotoApp(page, new URL(`/${locale}/login`, origin).toString(), testInfo, {
      marker: 'domcontentloaded',
    });

    await expect(page.getByTestId('tenant-chooser')).toHaveCount(0);

    // Auth endpoints must be rooted: /api/auth/* (never /{locale}/api/auth/*)
    // Probe a known Better Auth endpoint and assert it exists on the root origin.
    const signInRes = await page.request.post(
      new URL('/api/auth/sign-in/email', origin).toString(),
      {
        data: { email: 'invalid@example.com', password: 'invalid' },
        headers: { Origin: origin },
      }
    );
    expect(signInRes.status(), 'Expected /api/auth/* endpoint on root origin').not.toBe(404);
  });

  test('The door is locale-independent and never names a tenant', async ({ browser }, testInfo) => {
    // One entry door (owner, 2026-12-19): no host names a tenant, on any locale.
    const { origin } = projectInfo(testInfo.project.use.baseURL?.toString());
    expect(new URL(origin).host).toBe(e2eDoorHost());

    for (const targetLocale of ['sq', 'mk'] as const) {
      // A fresh context proves the door alone sets no tenant cookie.
      const context = await browser.newContext({ storageState: undefined, extraHTTPHeaders: {} });
      try {
        const page = await context.newPage();
        await gotoApp(page, new URL(`/${targetLocale}/login`, origin).toString(), testInfo, {
          marker: 'domcontentloaded',
        });

        // Origin must not drift, and the locale must be preserved (no rewrites).
        expect(new URL(page.url()).origin).toBe(origin);
        expect(new URL(page.url()).pathname).toBe(`/${targetLocale}/login`);
        await expect(page.getByTestId('tenant-chooser')).toHaveCount(0);

        const cookies = await context.cookies(new URL('/', origin).toString());
        expect(cookies.filter(cookie => cookie.name === 'tenantId')).toHaveLength(0);
      } finally {
        await context.close();
      }
    }
  });

  test('Neutral host resolves a default public tenant without showing chooser', async ({
    browser,
  }, testInfo) => {
    // Keep the neutral-host probe on the active isolated Playwright port.
    const neutral = neutralProjectURL(testInfo.project.use.baseURL?.toString());
    const context = await browser.newContext({ storageState: undefined });
    const page = await context.newPage();

    await gotoApp(page, `${neutral.origin}/en/login`, testInfo, { marker: 'domcontentloaded' });

    await expect(page.getByTestId('tenant-chooser')).toHaveCount(0);

    await context.close();
  });

  test('Neutral host keeps auth entry chooser-free even if locale is /sq', async ({
    browser,
  }, testInfo) => {
    const neutral = neutralProjectURL(testInfo.project.use.baseURL?.toString());
    const context = await browser.newContext({ storageState: undefined });
    const page = await context.newPage();

    await gotoApp(page, `${neutral.origin}/sq/login`, testInfo, { marker: 'domcontentloaded' });

    await expect(page.getByTestId('tenant-chooser')).toHaveCount(0);

    await context.close();
  });

  test('Neutral host skips chooser when tenantId cookie exists', async ({ browser }, testInfo) => {
    const neutral = neutralProjectURL(testInfo.project.use.baseURL?.toString());
    const context = await browser.newContext();

    await context.addCookies([
      {
        name: 'tenantId',
        value: 'tenant_ks',
        domain: '127.0.0.1',
        path: '/',
        httpOnly: false,
        sameSite: 'Lax',
      },
    ]);

    const page = await context.newPage();
    // Rely on the cookie while preserving the active neutral-host port.
    await gotoApp(page, `${neutral.origin}/sq/login`, testInfo, { marker: 'domcontentloaded' });

    await expect(page.getByTestId('tenant-chooser')).toHaveCount(0);

    await context.close();
  });
});
