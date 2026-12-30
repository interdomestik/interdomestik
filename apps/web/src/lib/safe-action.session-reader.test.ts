import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { authorizedSession, STAFF_A } from '@/test/safe-action-harness';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  authorizeReadOnly: vi.fn(),
  write: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('@/lib/tenant-authority.server', () => ({
  authorizeSessionTenant: mocks.authorize,
  authorizeReadOnlySessionTenant: mocks.authorizeReadOnly,
}));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.write }));
vi.mock('@sentry/nextjs', () => ({
  captureException: mocks.capture,
  setUser: vi.fn(),
  setTag: vi.fn(),
}));
vi.mock('next/navigation', importOriginal => importOriginal());

import { ROLE_STAFF } from './roles.core';
import { defineAction, defineFormAction, runAuthenticatedAction } from './safe-action';

const STAFF_ONLY = [ROLE_STAFF] as const;
const claimInput = z.strictObject({ claimId: z.string().min(1), note: z.string().max(10) });

describe('safe-action session readers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.write.mockResolvedValue({ ok: true });
    mocks.authorize.mockResolvedValue(authorizedSession(STAFF_A));
    mocks.authorizeReadOnly.mockResolvedValue(authorizedSession(STAFF_A));
  });

  describe.each([
    {
      mode: 'read-only',
      options: { readOnlySession: true } as const,
      selected: mocks.authorizeReadOnly,
      unused: mocks.authorize,
    },
    {
      mode: 'renewing by default',
      options: {},
      selected: mocks.authorize,
      unused: mocks.authorizeReadOnly,
    },
  ])('$mode session reader', ({ options, selected, unused }) => {
    const definition = {
      name: 'claims.note',
      basis: { kind: 'role', roles: STAFF_ONLY } as const,
      input: claimInput,
      subject: { type: 'claim', from: 'claimId' } as const,
      handler: () => Promise.resolve('done'),
      ...options,
    };

    it('selects only that reader for defineAction', async () => {
      expect(await defineAction(definition)({ claimId: 'c-1', note: 'ok' })).toEqual({
        success: true,
        data: 'done',
      });
      expect(selected).toHaveBeenCalledExactlyOnceWith(expect.any(Headers));
      expect(unused).not.toHaveBeenCalled();
    });

    it('selects only that reader for defineFormAction', async () => {
      const data = new FormData();
      data.set('claimId', 'c-1');
      data.set('note', 'ok');
      expect(await defineFormAction(definition)(undefined, data)).toEqual({
        success: true,
        data: 'done',
      });
      expect(selected).toHaveBeenCalledExactlyOnceWith(expect.any(Headers));
      expect(unused).not.toHaveBeenCalled();
    });
  });

  it('selects only the renewing session reader for runAuthenticatedAction', async () => {
    expect(await runAuthenticatedAction(() => Promise.resolve('done'))).toEqual({
      success: true,
      data: 'done',
    });
    expect(mocks.authorize).toHaveBeenCalledExactlyOnceWith(expect.any(Headers));
    expect(mocks.authorizeReadOnly).not.toHaveBeenCalled();
  });
});
