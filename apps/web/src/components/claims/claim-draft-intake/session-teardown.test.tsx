import { authClient } from '@/lib/auth-client';
import { renderHook } from '@testing-library/react';
import { aroundAll, it, vi } from 'vitest';

aroundAll(async runSuite => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    await runSuite();
    // Vitest removes the window methods when it tears down jsdom for this file.
    vi.stubGlobal('removeEventListener', undefined);
    vi.runOnlyPendingTimers();
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it('unmounts the real auth session hook before jsdom teardown', () => {
  const { unmount } = renderHook(() => authClient.useSession());
  unmount();
});
