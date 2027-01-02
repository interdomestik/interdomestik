import { authClient } from '@/lib/auth-client';
import { renderHook } from '@testing-library/react';
import { aroundAll, expect, it, vi } from 'vitest';

const pendingUnmounts: Array<() => void> = [];

aroundAll(async runSuite => {
  try {
    await runSuite();
    // Vitest removes the window methods when it tears down jsdom for this file.
    vi.stubGlobal('removeEventListener', undefined);
    expect(pendingUnmounts.length).toBeGreaterThan(0);
    for (const unmount of pendingUnmounts) unmount();
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it('unmounts the real auth session hook before jsdom teardown', () => {
  const clearTimeout = vi.spyOn(globalThis, 'clearTimeout');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  clearTimeout.mockImplementation(() => {
    throw new Error('test clearTimeout is still installed');
  });
  const timeouts = vi.spyOn(globalThis, 'setTimeout');
  const { unmount } = renderHook(() => authClient.useSession());
  unmount();
  // Keep the delayed callbacks available after the shared teardown restores the clock.
  for (const [callback, delay, ...args] of timeouts.mock.calls) {
    if (delay) pendingUnmounts.push(() => callback(...args));
  }
  expect(pendingUnmounts).not.toHaveLength(0);
});
