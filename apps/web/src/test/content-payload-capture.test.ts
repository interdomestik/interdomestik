import { describe, expect, it } from 'vitest';
import { deferred, visitPayload } from './content-payload-capture.test-support';

describe('content payload capture lifecycle', () => {
  it('drains a forbidden response admitted during awaited unroute', async () => {
    const visit = visitPayload();
    const body = deferred<string>();
    visit.text.mockImplementationOnce(() => body.promise);
    visit.unroute.mockImplementationOnce(async () => {
      visit.receive();
      await Promise.resolve();
      body.resolve('PRIVATE');
    });
    await expect(visit.capture(() => Promise.resolve())).rejects.toMatchObject({
      actual: [expect.stringContaining('forbidden sentinel: PRIVATE')],
    });
    expect(visit.events.eventNames()).toEqual([]);
    expect(visit.goto.mock.invocationCallOrder[0]).toBeLessThan(
      visit.unroute.mock.invocationCallOrder[0]
    );
  });
  it.each([false, true])('drains original bytes before cleanup (explicit wait=%s)', async wait => {
    const visit = visitPayload();
    await visit.capture(async capture => {
      await visit.intercept();
      visit.events.emit('response', visit.response);
      const payload = capture.checkedPayload(visit.response);
      expect(capture.checkedPayload(visit.response)).toBe(payload);
      expect(capture.checkedPayload(visit.request)).toBe(payload);
      if (!wait) return;
      await expect(payload).resolves.toBe('metadata');
      await capture.settled();
      expect(capture.checkedPayloadCount).toBe(1);
    });
    expect(visit.text).toHaveBeenCalledOnce();
    expect(visit.routed.fallback).toHaveBeenCalledOnce();
    expect(visit.routed.fetch).not.toHaveBeenCalled();
    expect(visit.goto).toHaveBeenCalledWith('about:blank');
    expect(visit.unroute).toHaveBeenCalledWith('**/*', visit.route.mock.calls[0][1]);
    expect(visit.events.eventNames()).toEqual([]);
  });
  it.each([false, true])('rejects and never counts forbidden bytes (action=%s)', async action => {
    const visit = visitPayload('PRIVATE', action);
    await expect(
      visit.capture(async capture => {
        if (action) await visit.intercept();
        else visit.receive();
        await expect(capture.checkedPayload(visit.response)).rejects.toThrow(
          'forbidden sentinel: PRIVATE'
        );
        expect(capture.checkedPayloadCount).toBe(0);
      })
    ).rejects.toThrow('every matching response body was received and checked');
    expect(visit.events.eventNames()).toEqual([]);
    if (!action) return;
    expect(visit.routed.abort).toHaveBeenCalledOnce();
    expect(visit.routed.fulfill).not.toHaveBeenCalled();
    expect(visit.text).not.toHaveBeenCalled();
    expect(visit.unroute).toHaveBeenCalledOnce();
  });
  it.each([false, true])('leaves nonmatches uncaptured and untouched (action=%s)', async action => {
    const visit = visitPayload('PRIVATE', action);
    await visit.capture(async capture => {
      if (action) await visit.intercept();
      else visit.receive();
      visit.events.emit('response', visit.response);
      visit.events.emit('requestfailed', visit.request);
      expect(() => capture.checkedPayload(visit.request)).toThrow('Request was not captured');
      expect(capture.checkedPayloadCount).toBe(0);
      await capture.settled();
    }, false);
    if (action) expect(visit.routed.fallback).toHaveBeenCalledOnce();
    expect(visit.routed.fetch).not.toHaveBeenCalled();
    expect(visit.text).not.toHaveBeenCalled();
  });
  it.each(['fetch', 'body', 'fulfill', 'redirect'] as const)('fails action %s', async stage => {
    const visit = visitPayload('metadata', true);
    const failure = new Error(`${stage} failed`);
    if (stage === 'body') visit.body.mockRejectedValueOnce(failure);
    else if (stage === 'redirect') visit.status.mockReturnValueOnce(303);
    else visit.routed[stage].mockRejectedValueOnce(failure);
    await expect(
      visit.capture(async capture => {
        await visit.intercept();
        await expect(capture.checkedPayload(visit.request)).rejects.toThrow(
          stage === 'redirect' ? 'unexpected redirect 303 -> /login' : `${stage} failed`
        );
      })
    ).rejects.toThrow('every matching response body was received and checked');
    expect(visit.routed.abort).toHaveBeenCalledOnce();
    expect(visit.routed.fetch).toHaveBeenCalledOnce();
    expect(visit.text).not.toHaveBeenCalled();
  });
  it('unroutes after visit failure and preserves the primary error with capture context', async () => {
    const visit = visitPayload('PRIVATE', true);
    await expect(
      visit.capture(async () => {
        await visit.intercept();
        throw new Error('visit failed');
      })
    ).rejects.toThrow('visit failed\nContent payload capture failures:\n');
    expect(visit.unroute).toHaveBeenCalledWith('**/*', visit.route.mock.calls[0][1]);
    expect(visit.events.eventNames()).toEqual([]);
  });
  it.each([false, true])('keeps unfulfilled request failures fatal (action=%s)', async action => {
    const visit = visitPayload('metadata', action);
    await expect(
      visit.capture(capture => {
        visit.receive('requestfailed');
        expect(capture.checkedPayloadCount).toBe(0);
        return Promise.resolve();
      })
    ).rejects.toMatchObject({
      actual: expect.arrayContaining([expect.stringContaining('request failed: net::ERR_ABORTED')]),
    });
    expect(visit.routed.fulfill).not.toHaveBeenCalled();
  });
  it.each([false, true])('fails bypassed actions (service worker=%s)', async serviceWorker => {
    const visit = visitPayload('metadata', true);
    Object.assign(visit.response, { fromServiceWorker: () => serviceWorker });
    await expect(
      visit.capture(() => {
        visit.receive();
        visit.events.emit('requestfinished', visit.request);
        return Promise.resolve();
      })
    ).rejects.toMatchObject({
      actual: [`${visit.request.url()}: action response bypassed interception`],
    });
    expect(visit.text).not.toHaveBeenCalled();
  });
});
