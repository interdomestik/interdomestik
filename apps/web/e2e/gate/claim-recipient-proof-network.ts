import type { Page, Route } from '@playwright/test';
import { expect } from '../fixtures/auth.fixture';
import { createSignal } from './signal-wait.fixture';

function trackLostAnswer() {
  const committed = createSignal<void>();
  const disconnected = createSignal<void>();
  const stop = createSignal<void>();
  const finished = Promise.all([committed.promise, disconnected.promise]);
  // The route can fail before the click returns and the spec starts waiting.
  void finished.catch(() => undefined);

  return {
    finished,
    stop: stop.resolve,
    async drop(route: Route) {
      try {
        // On teardown, release the browser request without waiting for the server.
        // A late fetch result can no longer act on the route.
        const response = await Promise.race([route.fetch(), stop.promise]);
        if (response) {
          expect(response.status()).toBe(200);
          committed.resolve();
        }
      } catch (error) {
        committed.reject(error);
      }

      try {
        await route.abort('failed');
        disconnected.resolve();
      } catch (error) {
        disconnected.reject(error);
      }
    },
  };
}

export async function withLostWriteAnswer(
  page: Page,
  field: 'recipientProof' | 'correctsId',
  run: (payloads: readonly string[], lostAnswer: Promise<[void, void]>) => Promise<void>
) {
  const payloads: string[] = [];
  const endpoint = page.url().split('#')[0];
  const answer = trackLostAnswer();
  let heldWrite: Promise<void> | undefined;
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
        heldWrite = answer.drop(route);
        await heldWrite;
        return;
      }
    }
    await route.continue();
  };
  let completed = false;
  try {
    await page.route(endpoint, intercept);
    await run(payloads, answer.finished);
    completed = true;
  } finally {
    answer.stop();
    await Promise.all([page.unroute(endpoint, intercept), heldWrite]).catch(error => {
      // Keep the spec's original failure if the page is already tearing down.
      if (completed) throw error;
    });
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
