import type { Response } from '@playwright/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deferred, visitPayload } from './content-payload-capture.test-support';

describe('content payload capture lifecycle', () => {
  afterEach(() => vi.useRealTimers());
  it.each(['net::ERR_CONNECTION_RESET', 'net::ERR_ABORTED', 'finished', 'timeout'])(
    'waits for terminal browser event after cleanup fulfill: %s',
    async terminal => {
      vi.useFakeTimers();
      const visit = visitPayload('metadata', true);
      const fetched = deferred<typeof visit.fetched>();
      let handlerSettled = false;
      visit.failure.mockReturnValue({ errorText: terminal });
      visit.routed.fetch.mockImplementationOnce(() => fetched.promise);
      visit.goto.mockImplementationOnce(() => {
        void visit.intercept().then(() => {
          handlerSettled = true;
        });
        return Promise.resolve();
      });
      visit.unroute.mockImplementationOnce(() => Promise.resolve(fetched.resolve(visit.fetched)));
      visit.routed.fulfill.mockImplementationOnce(() => {
        if (terminal !== 'timeout')
          setTimeout(() => {
            expect(handlerSettled).toBe(true);
            visit.events.emit(
              terminal === 'finished' ? 'requestfinished' : 'requestfailed',
              visit.request
            );
          }, 0);
        return Promise.resolve();
      });
      const result = visit.capture(() => Promise.resolve()).catch(error => error.actual);
      await vi.advanceTimersByTimeAsync(9_999);
      expect(visit.events.listenerCount('requestfinished')).toBe(terminal === 'timeout' ? 1 : 0);
      await vi.advanceTimersByTimeAsync(1);
      const error =
        terminal === 'timeout'
          ? 'action request never completed in the browser'
          : 'request failed: net::ERR_CONNECTION_RESET';
      expect(await result).toEqual(
        terminal === 'finished' || terminal === 'net::ERR_ABORTED'
          ? undefined
          : [expect.stringContaining(error)]
      );
      expect(visit.routed.fulfill).toHaveBeenCalledOnce();
      expect(visit.events.eventNames()).toEqual([]);
    }
  );
  it.each(['requestfinished', 'requestfailed'] as const)(
    'keeps the page mounted until %s after action fulfillment',
    async event => {
      vi.useFakeTimers();
      const visit = visitPayload('metadata', true);
      const terminal = vi.fn();
      visit.events.once(event, terminal);

      const result = visit.capture(async capture => {
        await visit.intercept();
        // Chromium can lose the terminal event if cleanup has already left the page.
        setTimeout(() => {
          if (visit.goto.mock.calls.length === 0) visit.events.emit(event, visit.request);
        }, 1);
        return capture.checkedPayload(visit.request);
      });

      await Promise.all([expect(result).resolves.toBe('metadata'), vi.runAllTimersAsync()]);
      expect(visit.routed.fulfill.mock.invocationCallOrder[0]).toBeLessThan(
        terminal.mock.invocationCallOrder[0]
      );
      expect(terminal.mock.invocationCallOrder[0]).toBeLessThan(
        visit.goto.mock.invocationCallOrder[0]
      );
      expect(visit.goto).toHaveBeenCalledExactlyOnceWith('about:blank');
      expect(visit.events.eventNames()).toEqual([]);
    }
  );
  it('refuses an action fulfilled during the visit without a browser terminal event', async () => {
    vi.useFakeTimers();
    const visit = visitPayload('metadata', true);
    const result = visit.capture(() => visit.intercept());

    await Promise.all([
      expect(result).rejects.toMatchObject({
        actual: [`${visit.request.url()}: action request never completed in the browser`],
      }),
      vi.runAllTimersAsync(),
    ]);
    expect(visit.routed.fulfill).toHaveBeenCalledOnce();
    expect(visit.goto).toHaveBeenCalledExactlyOnceWith('about:blank');
    expect(visit.events.eventNames()).toEqual([]);
  });
  it.each([
    ['net::ERR_ABORTED', 'before', true],
    ['net::ERR_ABORTED', 'after', true],
    ['net::ERR_ABORTED', 'before', false],
    ['net::ERR_ABORTED', 'after', false],
    ['net::ERR_CONNECTION_RESET', 'after', true],
  ] as const)('reconciles %s %s fulfill (success=%s)', async (errorText, timing, succeeds) => {
    const visit = visitPayload('metadata', true);
    visit.failure.mockReturnValue({ errorText });
    const fulfillment = deferred<void>();
    const entered = deferred<void>();
    visit.routed.fulfill.mockImplementationOnce(() => {
      entered.resolve();
      return fulfillment.promise;
    });
    const result = visit.capture(async capture => {
      const routed = visit.intercept();
      await entered.promise;
      if (timing === 'before') visit.events.emit('requestfailed', visit.request);
      if (succeeds) fulfillment.resolve();
      else fulfillment.reject(new Error('fulfill failed'));
      await routed;
      if (timing === 'after') visit.events.emit('requestfailed', visit.request);
      if (!succeeds) return;
      const payload = capture.checkedPayload(visit.request);
      expect(capture.checkedPayload(visit.response)).toBe(payload);
      await expect(payload).resolves.toBe('metadata');
      visit.events.emit('response', visit.response);
      await capture.settled();
      expect(capture.checkedPayloadCount).toBe(1);
    });
    if (succeeds && errorText === 'net::ERR_ABORTED') await expect(result).resolves.toBeUndefined();
    else
      await expect(result).rejects.toMatchObject({
        actual: expect.arrayContaining([expect.stringContaining(`request failed: ${errorText}`)]),
      });
    expect(visit.routed.fetch).toHaveBeenCalledExactlyOnceWith({
      maxRedirects: 0,
      maxRetries: 0,
      timeout: 30_000,
    });
    expect(visit.body).toHaveBeenCalledOnce();
    expect(visit.text).not.toHaveBeenCalled();
    if (succeeds) {
      expect(visit.routed.fulfill).toHaveBeenCalledExactlyOnceWith({
        response: visit.fetched,
        body: Buffer.from('metadata'),
      });
      expect(visit.routed.abort).not.toHaveBeenCalled();
      expect(visit.unroute).toHaveBeenCalledWith('**/*', visit.route.mock.calls[0][1]);
    }
  });
  it('accepts an action response followed only by ERR_ABORTED after fulfill', async () => {
    const visit = visitPayload('metadata', true);
    const response = deferred<Response>();
    visit.events.once('response', response.resolve);
    visit.routed.fulfill.mockImplementationOnce(() => {
      visit.events.emit('response', visit.response);
      return Promise.resolve();
    });
    const capture = await visit.capture(async capture => {
      const intercepted = visit.intercept();
      await expect(capture.checkedPayload(await response.promise)).resolves.toBe('metadata');
      await intercepted;
      visit.events.emit('requestfailed', visit.request);
      return capture;
    });
    expect(capture.checkedPayloadCount).toBe(1);
  });
});
