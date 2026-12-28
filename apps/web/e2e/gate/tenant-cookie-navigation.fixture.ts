import { openStaffCaseRow } from './staff-case-disclosures';
import type { Locator, Page, Request, TestInfo } from '@playwright/test';

import { expect } from '../fixtures/auth.fixture';
import { routes } from '../routes';
import { initializeConsent } from '../utils/consent';
import { gotoApp } from '../utils/navigation';

/** Next.js keeps a hidden copy of a page that was left. */
export const visible = (locator: Locator) => locator.filter({ visible: true });

export async function openStaffCase(page: Page, info: TestInfo, claimId: string): Promise<void> {
  await initializeConsent(page);
  await gotoApp(page, routes.staffClaimDetail(claimId, info), info, {
    marker: 'staff-claim-detail-messaging',
  });
  await openStaffCaseRow(page.getByTestId('messaging-panel'));
}

/** The test hosts use plain HTTP, where browsers offer no crypto.randomUUID. */
export async function provideRandomUuid(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const uuid = () =>
      '10000000-1000-4000-8000-100000000000'.replace(/[018]/gu, digit => {
        const [random = 0] = crypto.getRandomValues(new Uint8Array(1));
        return (Number(digit) ^ (random & (15 >> (Number(digit) / 4)))).toString(16);
      });
    crypto.randomUUID ??= uuid as Crypto['randomUUID'];
  });
}

function signal() {
  let resolve = () => {};
  const promise = new Promise<void>(done => {
    resolve = done;
  });
  return { promise, resolve: () => resolve() };
}

/**
 * Holds the answers of server actions back: the change is saved, but the browser does not know it
 * until `deliver` runs. `saved` resolves once the server answered.
 *
 * `deliver` waits until the held route is fulfilled, not for `response.finished()`: when the page is
 * left while the body still streams, the browser may never report that body as finished.
 */
export async function holdActionAnswers(page: Page) {
  const held = signal();
  const answered = signal();
  const delivered = signal();
  const isAction = (request: Request) =>
    request.method() === 'POST' && Boolean(request.headers()['next-action']);
  await page.route('**/*', async route => {
    if (!isAction(route.request())) return route.fallback();
    const response = await route.fetch();
    answered.resolve();
    await held.promise;
    await route.fulfill({ response }).finally(delivered.resolve);
  });
  return {
    saved: answered.promise,
    deliver: async () => {
      held.resolve();
      await delivered.promise;
      await page.unrouteAll({ behavior: 'wait' });
    },
  };
}

/** Navigates through Next's own router, so the browser's Back button stays inside the app. */
export async function softGo(
  page: Page,
  info: TestInfo,
  path: string,
  onTheWay?: () => Promise<void>
): Promise<void> {
  const target = `/${routes.getLocale(info)}${path}`;
  await page.evaluate(href => {
    (globalThis as unknown as { next: { router: { push(url: string): void } } }).next.router.push(
      href
    );
  }, target);
  await onTheWay?.();
  await expect(page).toHaveURL(url => url.pathname === target);
}

/**
 * Visits the pages and returns with Back. Next.js keeps the state of three pages, so after four
 * others the first page starts again from the data the browser holds for it.
 *
 * `deliver` lets the held answer through. By default it arrives on the first other page. A form that
 * saves inside a React transition keeps the browser on its page until the answer is there: such a
 * page is left with 'on the way', where the answer arrives after the click on the link.
 */
export async function leaveAndComeBack(
  page: Page,
  info: TestInfo,
  paths: readonly [string, string, string, string],
  deliver: () => Promise<void>,
  arrival: 'after leaving' | 'on the way' = 'after leaving'
): Promise<void> {
  const start = page.url();
  await softGo(page, info, paths[0], arrival === 'on the way' ? deliver : undefined);
  if (arrival === 'after leaving') await deliver();
  await softGo(page, info, paths[1]);
  await softGo(page, info, paths[2]);
  await softGo(page, info, paths[3]);
  await page.evaluate(() => history.go(-4));
  await expect(page).toHaveURL(start);
}

/**
 * Every page read by Next's router renews the tenant cookie, pages loaded ahead included, and the
 * menu loads ahead again after each refresh. `pause` waits for the reads under way and holds new
 * ones back, so that only the action under test can write the cookie; `resume` lets them go on.
 */
export async function controlRouterReads(page: Page) {
  const underWay = new Set<Request>();
  let held: ReturnType<typeof signal> | undefined;
  const isRead = (request: Request) => request.method() === 'GET' && request.headers().rsc === '1';
  page.on('request', request => {
    if (isRead(request) && !held) underWay.add(request);
  });
  page.on('response', response => underWay.delete(response.request()));
  page.on('requestfailed', request => underWay.delete(request));
  await page.route('**/*', async route => {
    const request = route.request();
    if (held && isRead(request) && !underWay.has(request)) {
      await held.promise;
      // Released reads are under way again; one the page gave up in the meantime is not.
      if (!request.failure()) underWay.add(request);
    }
    await route.fallback();
  });
  return {
    pause: async () => {
      held = signal();
      await expect.poll(() => underWay.size).toBe(0);
    },
    resume: () => {
      held?.resolve();
      held = undefined;
    },
  };
}

/** Records every read of the open route by Next's router, prefetches excluded. */
export function watchRouteReads(page: Page): string[] {
  const pathname = new URL(page.url()).pathname;
  const reads: string[] = [];
  page.on('request', request => {
    const headers = request.headers();
    const isRouteRead = request.method() === 'GET' && headers.rsc === '1';
    if (!isRouteRead || headers['next-router-prefetch']) return;
    if (new URL(request.url()).pathname === pathname) reads.push(request.url());
  });
  return reads;
}
