import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ complete: vi.fn(), schedule: vi.fn() }));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: vi.fn() }));
vi.mock('./agent-crm-follow-up.core', () => ({
  completeAgentLeadFollowUpCore: mocks.complete,
  scheduleAgentLeadFollowUpCore: mocks.schedule,
}));

import { completeAgentLeadFollowUp, scheduleAgentLeadFollowUp } from './agent-crm-follow-up';

describe('lead follow-up forms without a message', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ['schedule', scheduleAgentLeadFollowUp, mocks.schedule],
    ['complete', completeAgentLeadFollowUp, mocks.complete],
  ])('reads the lead again after a refused %s, and only then', async (_name, action, core) => {
    core.mockResolvedValueOnce({ success: true });
    await action(new FormData());
    expect(refresh).not.toHaveBeenCalled();

    core.mockResolvedValueOnce({ success: false, error: 'conflict' });
    await action(new FormData());
    expect(refresh).toHaveBeenCalledOnce();
  });
});
