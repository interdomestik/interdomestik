import type { E2EUserKey } from '@interdomestik/database';
import { test as base, expect, type Page, type TestInfo } from '@playwright/test';
import { routes } from '../routes';
import { gotoApp } from '../utils/navigation';
import { configuredDoorOrigin } from './door-origin';

type Identity = { id: string; tenantId: string | null; role: string; branchId: string | null };
type Locale = 'sq' | 'mk' | 'en';
type Door = {
  visit: (path: string, marker: string) => ReturnType<typeof gotoApp>;
  login: (actor: E2EUserKey, locale: Locale) => Promise<Identity>;
  page: Page;
  origin: string;
};

export const test = base.extend<{ openDoor: () => Promise<Door> }>({
  openDoor: async ({ browser, baseURL }, use, info) => {
    const origin = configuredDoorOrigin();
    if (
      info.project.name !== 'door-7b' ||
      baseURL !== origin ||
      info.project.use.extraHTTPHeaders ||
      info.project.use.storageState ||
      info.project.use.trace !== 'off' ||
      info.project.use.screenshot !== 'off' ||
      info.project.use.video !== 'off' ||
      process.env.PLAYWRIGHT_NO_COPY_PROMPT !== '1'
    ) {
      throw new Error('Expected the dedicated door-7b project without inherited state or headers');
    }

    const { assertClosedServicesDatabase } =
      await import('../../e2e-mac/closed-services-target.fixture');
    // This checks the isolated fixture and restricted runtime targets without connecting.
    assertClosedServicesDatabase();
    if (process.env.DATABASE_URL !== process.env.E2E_DATABASE_URL) {
      throw new Error('DATABASE_URL must be the dedicated E2E_DATABASE_URL');
    }

    const contexts: Awaited<ReturnType<typeof browser.newContext>>[] = [];
    try {
      await use(async () => {
        const context = await browser.newContext({
          baseURL: origin,
          serviceWorkers: 'block',
          storageState: { cookies: [], origins: [] },
        });
        contexts.push(context);
        await context.route('**/*', route =>
          new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
        );
        await context.addCookies([{ name: 'cookie_consent', value: 'necessary', url: origin }]);
        const page = await context.newPage();
        return {
          page,
          origin,
          visit: (path, marker) => visitDoor(page, origin, info, path, marker),
          login: async (actor, locale) => {
            const [{ E2E_PASSWORD, E2E_USERS }, { requireDoorActor }] = await Promise.all([
              import('@interdomestik/database'),
              import('../fixtures/one-door-data.fixture'),
            ]);
            const identity = await requireDoorActor(actor);
            await signIn(
              page,
              origin,
              info,
              locale,
              E2E_USERS[actor].email,
              E2E_PASSWORD,
              identity
            );
            return identity;
          },
        };
      });
    } finally {
      await Promise.all(contexts.map(context => context.close()));
    }
  },
});

export { expect };

async function visitDoor(page: Page, origin: string, info: TestInfo, path: string, marker: string) {
  if (!path.startsWith('/') || new URL(path, origin).origin !== origin) {
    throw new Error('Expected an application path on the configured door');
  }
  const response = await gotoApp(page, path, info, { baseURL: origin, marker });
  expect(new URL(page.url()).origin).toBe(origin);
  return response;
}

export async function signIn(
  page: Page,
  origin: string,
  info: TestInfo,
  locale: Locale,
  email: string,
  password: string,
  identity: Identity
) {
  const { interactiveLogin } = await import('../gate/test/login-handoff-page');
  await visitDoor(page, origin, info, routes.login(locale), 'auth-ready');
  await interactiveLogin(page, locale);
  await page.getByTestId('login-email').fill(email);
  await page.getByTestId('login-password').fill(password);
  const [reply] = await Promise.all([
    page.waitForResponse(response => {
      const url = new URL(response.url());
      return (
        url.origin === origin &&
        url.pathname === '/api/auth/sign-in/email' &&
        response.request().method() === 'POST'
      );
    }),
    page.getByTestId('login-submit').click(),
  ]);
  expect(reply.status()).toBe(200);
  await page.waitForURL(url => url.origin === origin && url.pathname !== routes.login(locale), {
    waitUntil: 'load',
  });
  await expectSession(page, identity);
}

async function expectSession(page: Page, identity: Identity) {
  const { requestFromDoor } = await import('../fixtures/one-door.fixture');
  const response = await requestFromDoor(page, new URL('/api/auth/get-session', page.url()).href);
  expect(response.status).toBe(200);
  const { user } = JSON.parse(response.body.toString('utf8')) ?? {};
  expect({
    id: user?.id,
    tenantId: user?.tenantId,
    role: user?.role,
    branchId: user?.branchId ?? null,
  }).toEqual(identity);
}
