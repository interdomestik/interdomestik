import type { Page, Route } from '@playwright/test';
import { expect } from '../fixtures/auth.fixture';

export async function withLostWriteAnswer(
  page: Page,
  field: 'recipientProof' | 'correctsId',
  run: (payloads: readonly string[]) => Promise<void>
) {
  const payloads: string[] = [];
  const endpoint = page.url().split('#')[0];
  const intercept = async (route: Route) => {
    const request = route.request();
    const payload = request.postData();
    if (
      request.method() === 'POST' &&
      request.headers()['next-action'] &&
      payload?.includes('"' + field + '"')
    ) {
      payloads.push(payload);
      if (payloads.length === 1) {
        const committed = await route.fetch();
        expect(committed.status()).toBe(200);
        await route.abort('failed');
        return;
      }
    }
    await route.continue();
  };
  await page.route(endpoint, intercept);
  try {
    await run(payloads);
  } finally {
    await page.unroute(endpoint, intercept);
  }
}

export function refreshMountedRegister(page: Page) {
  // The same App Router refresh used by the register after a save.
  return page.evaluate(() => {
    const app = window as Window & { next?: { router?: { refresh: () => void } } };
    if (!app.next?.router) throw new Error('No mounted App Router');
    app.next.router.refresh();
  });
}
