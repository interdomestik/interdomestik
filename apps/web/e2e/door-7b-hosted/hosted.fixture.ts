import {
  test as base,
  expect,
  type BrowserContext,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { checkDocument } from './documents';
import { routes } from '../routes';
import { actors, type Actor } from './catalogue';
import { hosted, origin, permitted, requireProof, type Plan } from './hosted-origin';

type Journey = (actor: Actor, visit: (page: Page) => Promise<void>) => Promise<void>;

function isolated(info: TestInfo) {
  const use = info.project.use;
  requireProof(
    info.project.name === 'door-7b-hosted' &&
      use.baseURL === origin &&
      !use.storageState &&
      !use.extraHTTPHeaders &&
      !use.ignoreHTTPSErrors &&
      use.trace === 'off' &&
      use.screenshot === 'off' &&
      use.video === 'off' &&
      use.serviceWorkers === 'block' &&
      process.env.PLAYWRIGHT_NO_COPY_PROMPT === '1'
  );
  requireProof(
    info.config.workers === 1 &&
      info.project.retries === 0 &&
      info.config.reporter.length === 1 &&
      info.config.reporter[0][0].endsWith('/door-7b-hosted/outcomes.ts')
  );
}

async function restrict(context: BrowserContext, storage: string) {
  let refused = false;
  await context.route('**/*', route => {
    const request = route.request();
    if (permitted(new URL(request.url()), storage, request.method())) return route.continue();
    if (request.isNavigationRequest() || request.method() !== 'GET') refused = true;
    return route.abort();
  });
  context.on('response', response => {
    const location = response.headers().location;
    if (location && response.status() >= 300 && response.status() < 400) {
      const next = URL.canParse(location, response.url()) && new URL(location, response.url());
      if (!next || next.origin !== origin || new URL(response.url()).origin !== origin)
        refused = true;
    }
  });
  return () => requireProof(!refused);
}

async function verifyBuild(page: Page, source: string) {
  requireProof(
    await page.evaluate(async commit => {
      const response = await fetch('/api/health', { redirect: 'error', cache: 'no-store' });
      const health = await response.json();
      return (
        response.status === 200 &&
        health?.status === 'healthy' &&
        health.build?.commitSha === commit &&
        health.build.deployEnv === 'staging'
      );
    }, source)
  );
}

async function session(
  page: Page,
  expected: { id: string; tenantId: string; role: string; branchId: string | null } | null
) {
  requireProof(new URL(page.url()).origin === origin);
  requireProof(
    await page.evaluate(async identity => {
      const reply = await fetch('/api/auth/get-session', { redirect: 'error', cache: 'no-store' });
      if (reply.status !== 200) return false;
      const result = await reply.json();
      if (!identity) return result === null;
      const user = result?.user;
      return (
        user?.id === identity.id &&
        user.tenantId === identity.tenantId &&
        user.role === identity.role &&
        (user.branchId ?? null) === identity.branchId
      );
    }, expected)
  );
}

// The local loginAtDoor loads seed credentials and a database actor. This fixture has neither.
async function login(page: Page, actor: Actor, plan: Plan, source: string) {
  const { locale, tenant, role } = actors[actor];
  const { id, branchId, landing, email } = plan.accounts[actor];
  const identity = { id, branchId, role, tenantId: tenant };
  requireProof(landing.startsWith(`/${locale}/`) && landing !== routes.login(locale));
  await page.goto(routes.login(locale));
  requireProof(page.url() === origin + routes.login(locale));
  await verifyBuild(page, source);
  await session(page, null);
  const field = page.getByTestId('login-password');
  const toggle = field.locator('..').getByRole('button');
  await expect(async () => {
    if ((await field.getAttribute('type')) === 'password') await toggle.click();
    await expect(field).toHaveAttribute('type', 'text', { timeout: 500 });
  }).toPass({ timeout: 10000 });
  await toggle.click();
  await expect(field).toHaveAttribute('type', 'password');
  requireProof(process.env[`PW_7B_${actor}_PASSWORD`]);
  await page.getByTestId('login-email').fill(email);
  await field.fill(process.env[`PW_7B_${actor}_PASSWORD`]!);
  const [response] = await Promise.all([
    page.waitForResponse(
      r => r.url() === origin + '/api/auth/sign-in/email' && r.request().method() === 'POST'
    ),
    page.getByTestId('login-submit').click(),
  ]);
  requireProof(response.status() === 200);
  await page.waitForURL(url => url.origin === origin && url.pathname === landing);
  await session(page, identity);
  return identity;
}

async function logout(page: Page) {
  requireProof(
    await page.evaluate(async () => {
      const response = await fetch('/api/auth/sign-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        redirect: 'error',
      });
      return response.status === 200;
    })
  );
  await session(page, null);
}

export const test = base.extend<{ journey: Journey }>({
  journey: async ({ browser }, use, info) => {
    isolated(info);
    await use(async (actor, visit) => {
      const { plan, storageOrigin, source } = hosted();
      const context = await browser.newContext({
        baseURL: origin,
        serviceWorkers: 'block',
        storageState: { cookies: [], origins: [] },
      });
      try {
        const check = await restrict(context, storageOrigin);
        await context.addCookies([{ name: 'cookie_consent', value: 'necessary', url: origin }]);
        const page = await context.newPage();
        const identity = await login(page, actor, plan, source);
        try {
          await visit(page);
          await session(page, identity);
        } finally {
          await logout(page);
          if (actor === 'KS_MEMBER')
            await checkDocument(page, plan.documents.KS_ANCHOR, 'anonymous', 'KS_ANCHOR');
        }
        await verifyBuild(page, source);
        check();
      } catch {
        throw new Error('Hosted journey failed');
      } finally {
        await context.close();
      }
    });
  },
});
