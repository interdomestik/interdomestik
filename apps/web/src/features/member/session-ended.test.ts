import { afterEach, describe, expect, it, vi } from 'vitest';

import { sessionHasEnded } from './session-ended';

const answer = (body: unknown, status = 200) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(Response.json(body, { status })))
  );

describe('sessionHasEnded', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is true only for the clear answer that there is no session', async () => {
    answer(null);
    await expect(sessionHasEnded()).resolves.toBe(true);
    answer({ user: { id: 'member-1' } });
    await expect(sessionHasEnded()).resolves.toBe(false);
    answer(null, 500);
    await expect(sessionHasEnded()).resolves.toBe(false);
  });

  it('claims nothing while the connection is broken', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch')))
    );
    await expect(sessionHasEnded()).resolves.toBe(false);
  });
});
