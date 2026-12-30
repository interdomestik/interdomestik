import { expect, type APIResponse, type Page, type Route, type TestInfo } from '@playwright/test';
import { createSignal, waitForTestSignal } from './signal-wait.fixture';

type Answer = { response: APIResponse; body?: string; intercept?: 'drop' | 'return' };
type HeldAnswer = { finished: Promise<void>; release: () => void };

/** Preparation reads the server answer. Only this scope settles the browser route. */
export async function withHeldAnswer<T>(
  page: Page,
  pattern: string,
  prepare: (route: Route) => Promise<Answer> | undefined,
  run: (answer: HeldAnswer) => Promise<T>
): Promise<T> {
  const finished = createSignal<void>();
  const released = createSignal<void>();
  const stop = createSignal<void>();
  const active = new Set<Promise<void>>();
  let taken = false;
  let stopping = false;
  let firstError: { error: unknown } | undefined;
  // A route error can arrive before the click returns and the test starts waiting.
  void finished.promise.catch(() => undefined);

  function fail(error: unknown) {
    firstError ??= { error };
    finished.reject(error);
  }

  async function hold(pending: Promise<Answer>): Promise<Answer> {
    const answer = await pending;
    if (!answer.intercept) return answer;
    if (taken) return { response: answer.response };
    taken = true;
    await released.promise;
    return answer;
  }

  async function handle(route: Route) {
    const pending = stopping || taken ? undefined : prepare(route);
    if (!pending) return route.fallback();

    const answer = await Promise.race([hold(pending), stop.promise]).catch(error => {
      fail(error);
      return undefined;
    });
    if (!answer || answer.intercept === 'drop') await route.abort('connectionreset');
    else await route.fulfill({ response: answer.response, body: answer.body });
    if (answer?.intercept) finished.resolve();
  }

  const intercept = async (route: Route) => {
    const handled = handle(route).catch(fail);
    active.add(handled);
    await handled;
    active.delete(handled);
  };
  await page.route(pattern, intercept);
  let result: T;
  try {
    result = await run({ finished: finished.promise, release: released.resolve });
  } finally {
    stopping = true;
    // Abort held routes promptly. A late fetch result cannot settle a route again.
    stop.resolve();
    released.resolve();
    await page.unroute(pattern, intercept).catch(fail);
    await Promise.all(active);
  }
  // Reached only when the test itself did not fail, so its own error always comes first.
  if (firstError) throw firstError.error;
  return result;
}

export function dropWriteAnswer(
  page: Page,
  info: TestInfo,
  phase: string,
  options: {
    matches: (route: Route) => boolean;
    submit: () => Promise<void>;
    expectMessage: () => Promise<void>;
    committed?: () => Promise<boolean>;
  }
) {
  let forwarded = false;
  async function prepare(route: Route): Promise<Answer> {
    forwarded = true;
    const response = await route.fetch();
    if (options.committed && !(await options.committed())) {
      forwarded = false;
      return { response };
    }
    expect(response.status()).toBe(200);
    return { response, intercept: 'drop' };
  }

  return withHeldAnswer(
    page,
    '**/*',
    route => (!forwarded && options.matches(route) ? prepare(route) : undefined),
    async ({ finished, release }) => {
      release();
      await options.submit();
      await waitForTestSignal(info, phase, finished);
      await options.expectMessage();
    }
  );
}
