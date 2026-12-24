import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  accept: vi.fn(),
  close: vi.fn(),
  reassign: vi.fn(),
}));

vi.mock('./context', () => ({
  getActionContext: vi.fn(() =>
    Promise.resolve({ session: null, authority: null, requestHeaders: {} })
  ),
}));
vi.mock('./lifecycle.core', () => ({
  acceptSupportHandoffCore: mocks.accept,
  closeSupportHandoffCore: mocks.close,
  reassignSupportHandoffCore: mocks.reassign,
}));

import { acceptSupportHandoff, closeSupportHandoff, reassignSupportHandoff } from './lifecycle';

describe('support handoff forms without a message', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ['accept', acceptSupportHandoff, mocks.accept],
    ['reassign', reassignSupportHandoff, mocks.reassign],
    ['close', closeSupportHandoff, mocks.close],
  ])('reads the queue again after a refused %s, and only then', async (_name, action, core) => {
    core.mockResolvedValueOnce({ success: true });
    await action(new FormData());
    expect(refresh).not.toHaveBeenCalled();

    core.mockResolvedValueOnce({ success: false, error: 'Handoff changed' });
    await action(new FormData());
    expect(refresh).toHaveBeenCalledOnce();
  });
});
