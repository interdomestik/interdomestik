import type { Page, Request, Response, Route } from '@playwright/test';
import { EventEmitter } from 'node:events';
import { vi } from 'vitest';
import { withContentPayloadCapture } from '../../e2e/gate/content-payload-capture';

vi.mock('@playwright/test', async () => ({ expect: (await import('vitest')).expect }));

export function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

export function visitPayload(payload = 'metadata', action = false) {
  const events = new EventEmitter();
  let navigated = false;
  const failure = vi.fn(() => ({ errorText: 'net::ERR_ABORTED' }));
  const request = {
    url: () => 'https://example.test/staff/support-handoffs',
    resourceType: () => (action ? 'fetch' : 'document'),
    method: () => (action ? 'POST' : 'GET'),
    headers: () => (action ? { 'next-action': 'detail' } : {}),
    failure,
  } as unknown as Request;
  const text = vi.fn(async () => {
    // Complete the body after headers and the visit callback.
    await Promise.resolve()
      .then(() => undefined)
      .then(() => undefined);
    if (navigated) throw new Error('Response body is not available after navigation');
    return payload;
  });
  const status = vi.fn(() => 200);
  const response = {
    request: () => request,
    status,
    headers: () => ({ location: '/login' }),
    text,
  } as unknown as Response;
  const goto = vi.fn(() => {
    navigated = true;
    return Promise.resolve();
  });
  const body = vi.fn(() => Promise.resolve(Buffer.from(payload)));
  const fetched = { status, headers: response.headers, body };
  const routed = {
    request: () => request,
    fetch: vi.fn(() => Promise.resolve(fetched)),
    fulfill: vi.fn(() => Promise.resolve()),
    abort: vi.fn(() => {
      events.emit('requestfailed', request);
      return Promise.resolve();
    }),
    fallback: vi.fn(() => Promise.resolve()),
  };
  const route = vi.fn<(pattern: string, handler: (route: Route) => Promise<void>) => Promise<void>>(
    () => Promise.resolve()
  );
  const unroute = vi.fn(() => Promise.resolve());
  const page = Object.assign(events, { goto, route, unroute }) as unknown as Page;
  return {
    events,
    request,
    response,
    fetched,
    routed,
    failure,
    text,
    goto,
    body,
    route,
    unroute,
    status,
    capture: <T>(visit: Parameters<typeof withContentPayloadCapture<T>>[2], matches = true) =>
      withContentPayloadCapture(page, { matches: () => matches, sentinels: ['PRIVATE'] }, visit),
    intercept: () => {
      events.emit('request', request);
      return route.mock.calls[0][1](routed as unknown as Route);
    },
    receive: (event = 'response') => {
      events.emit('request', request);
      events.emit(event, event === 'response' ? response : request);
    },
  };
}
