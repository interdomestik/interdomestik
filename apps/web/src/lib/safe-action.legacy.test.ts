import { MissingTenantError, UnauthorizedError } from '@interdomestik/shared-auth/errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { authorizedSession, MEMBER_A } from '@/test/safe-action-harness';

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), write: vi.fn(), capture: vi.fn() }));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.write }));
vi.mock('@sentry/nextjs', () => ({
  captureException: mocks.capture,
  setUser: vi.fn(),
  setTag: vi.fn(),
}));
vi.mock('next/navigation', async importOriginal => importOriginal());

import { notFound } from 'next/navigation';
import { actionFailure, markTargetRefused, runAuthenticatedAction } from './safe-action';
import { openAnswer } from './safe-action.failure';

function thrown(error: unknown) {
  // The wrapper awaits the handler inside its try, so a synchronous throw takes the same path.
  return runAuthenticatedAction(() => {
    throw error;
  });
}

function coded(name: string, code: string, message = 'denied') {
  return Object.assign(new Error(message), { name, code });
}

describe('runAuthenticatedAction (legacy) classification, design §4', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.write.mockResolvedValue({ ok: true });
    mocks.authorize.mockResolvedValue(authorizedSession(MEMBER_A));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('a typed UnauthorizedError is a refusal, recorded with operation legacy', async () => {
    expect(await thrown(new UnauthorizedError('Unauthorized'))).toEqual({
      success: false,
      code: 'UNAUTHORIZED',
      error: 'Unauthorized',
    });
    expect(mocks.write).toHaveBeenCalledWith(
      expect.objectContaining({
        entityId: 'legacy',
        metadata: { code: 'UNAUTHORIZED', basis: 'legacy', subject: { type: 'unknown' } },
      })
    );
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it('no longer matches text: a plain Error("Unauthorized") is an internal failure', async () => {
    expect(await thrown(new Error('Unauthorized'))).toEqual({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
      error: 'Internal Server Error',
    });
    expect(mocks.capture).toHaveBeenCalledTimes(1);
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it('a provider error is never a refusal, whatever its code', async () => {
    expect(await thrown(coded('APIError', 'UNAUTHORIZED'))).toMatchObject({
      code: 'INTERNAL_SERVER_ERROR',
    });
    expect(await thrown(coded('PostgresError', 'FORBIDDEN'))).toMatchObject({
      code: 'INTERNAL_SERVER_ERROR',
    });
  });

  it('a FORBIDDEN-like code outside the refusal list is not a refusal', async () => {
    expect(await thrown(coded('Error', 'FORBIDDEN_SOMETHING'))).toMatchObject({
      code: 'INTERNAL_SERVER_ERROR',
    });
  });

  it('a coded plain Error with a refusal code stays a refusal (permissions.core)', async () => {
    expect(await thrown(coded('Error', 'FORBIDDEN_SCOPE_MISMATCH', 'scope'))).toEqual({
      success: false,
      code: 'FORBIDDEN_SCOPE_MISMATCH',
      error: 'scope',
    });
  });

  it('AccessDeniedError without a code is UNAUTHORIZED', async () => {
    const error = Object.assign(new Error('no'), { name: 'AccessDeniedError' });
    expect(await thrown(error)).toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('MissingTenantError keeps the fixed message', async () => {
    expect(await thrown(new MissingTenantError('detail'))).toEqual({
      success: false,
      code: 'MISSING_TENANT',
      error: 'Missing tenant context',
    });
  });

  it('rethrows notFound and a bare NEXT_REDIRECT', async () => {
    await expect(runAuthenticatedAction(() => Promise.resolve(notFound()))).rejects.toThrow();
    await expect(thrown(new Error('NEXT_REDIRECT'))).rejects.toThrow('NEXT_REDIRECT');
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it('a nested framework error is rethrown through its cause', async () => {
    let control: unknown;
    try {
      notFound();
    } catch (error) {
      control = error;
    }
    await expect(thrown(new Error('wrapped', { cause: control }))).rejects.toBeDefined();
  });

  it.each([
    ['the forbidden() fallback', 'NEXT_HTTP_ERROR_FALLBACK;403'],
    ['the unauthorized() fallback', 'NEXT_HTTP_ERROR_FALLBACK;401'],
    ['a client-rendering bailout', 'BAILOUT_TO_CLIENT_SIDE_RENDERING'],
    ['a dynamic-usage rendering error', 'DYNAMIC_SERVER_USAGE'],
    ['a hanging-promise rejection (r2 H04)', 'HANGING_PROMISE_REJECTION'],
    ['a prerender interruption (r2 H04)', 'NEXT_PRERENDER_INTERRUPTED'],
  ])('rethrows %s without capture or record', async (_label, digest) => {
    const control = Object.assign(new Error(digest), { digest });
    await expect(thrown(control)).rejects.toBe(control);
    expect(mocks.capture).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it('a MissingTenantError name without its code is an internal failure', async () => {
    mocks.authorize.mockRejectedValueOnce(
      Object.assign(new Error('lookup failed'), { name: 'MissingTenantError' })
    );
    expect(await runAuthenticatedAction(() => Promise.resolve('never'))).toMatchObject({
      code: 'INTERNAL_SERVER_ERROR',
    });
    expect(mocks.capture).toHaveBeenCalledTimes(1);
  });

  it('a returned branded refusal is recorded once and stays concealed', async () => {
    const concealed = actionFailure('FORBIDDEN', 'row belongs elsewhere', { conceal: 'NOT_FOUND' });
    expect(await runAuthenticatedAction(() => Promise.resolve(concealed))).toEqual({
      success: false,
      error: 'Not found',
      code: 'NOT_FOUND',
    });
    expect(mocks.write).toHaveBeenCalledTimes(1);
    expect(mocks.write).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: expect.objectContaining({ code: 'FORBIDDEN' }) })
    );
  });

  it('records a passed-through { error, code } refusal without a success key', async () => {
    const passed = { error: 'Nope', code: 'UNAUTHORIZED' };
    expect(await runAuthenticatedAction(() => Promise.resolve(passed))).toBe(passed);
    expect(mocks.write).toHaveBeenCalledTimes(1);
  });

  it('keeps the duck-typed pass-through and records a passed-through refusal', async () => {
    const passed = { success: false, error: 'Nope', code: 'FORBIDDEN' };
    expect(await runAuthenticatedAction(() => Promise.resolve(passed))).toBe(passed);
    expect(mocks.write).toHaveBeenCalledTimes(1);
    const ok = { success: true, data: 1 };
    expect(await runAuthenticatedAction(() => Promise.resolve(ok))).toBe(ok);
    expect(mocks.write).toHaveBeenCalledTimes(1);
  });

  it('logs a signed-in session without a tenant for a case operation and writes nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.authorize.mockRejectedValueOnce(new MissingTenantError());
    const handler = vi.fn();
    const result = await runAuthenticatedAction(handler, {
      name: 'claims.updateDraft',
      target: { type: 'claim', from: 'claimId' },
      input: { claimId: 'c-1' },
    });
    expect(result).toEqual({
      success: false,
      code: 'MISSING_TENANT',
      error: 'Missing tenant context',
    });
    expect(warn).toHaveBeenCalledExactlyOnceWith('[SafeAction] refused', {
      operation: 'claims.updateDraft',
      code: 'MISSING_TENANT',
      basis: 'legacy',
      subjectType: 'claim',
    });
    expect(handler).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it('records a code-less marked denial and preserves the pass-through by identity', async () => {
    const response = { success: false, error: 'Claim not found' };
    const result = await runAuthenticatedAction(
      () => Promise.resolve(markTargetRefused(response)),
      {
        name: 'claims.updateDraft',
        target: { type: 'claim', from: 'claimId' },
        input: { claimId: 'c-1' },
      }
    );
    expect(result).toBe(response);
    expect(Reflect.ownKeys(result)).toEqual(['success', 'error']);
    expect(mocks.write).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        entityId: 'claims.updateDraft',
        metadata: { code: 'NOT_FOUND', basis: 'legacy', subject: { type: 'claim', id: 'c-1' } },
      })
    );
  });

  it('takes the private mark off the returned result', async () => {
    const response = { success: false, error: 'Claim not found' };
    const result = await runAuthenticatedAction(() => Promise.resolve(markTargetRefused(response)));
    expect(result).toBe(response);
    expect(openAnswer(result)).toEqual({ answer: response });
  });

  it('records a refusal code that a legacy result computes', async () => {
    const response = {
      success: false,
      error: 'Denied',
      get code() {
        return 'FORBIDDEN';
      },
    };
    expect(await runAuthenticatedAction(() => Promise.resolve(response))).toBe(response);
    expect(mocks.write).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ metadata: expect.objectContaining({ code: 'FORBIDDEN' }) })
    );
  });

  it.each(['success', 'code'] as const)(
    'classifies a legacy result whose %s throws a refusal, and records it once',
    async field => {
      const response = Object.defineProperty({ success: false, error: 'Denied' }, field, {
        get: () => {
          throw new UnauthorizedError('Unauthorized');
        },
      });
      expect(await runAuthenticatedAction(() => Promise.resolve(response))).toMatchObject({
        success: false,
        code: 'UNAUTHORIZED',
      });
      expect(mocks.write).toHaveBeenCalledTimes(1);
    }
  );

  it('passes a proxied legacy denial through and records it', async () => {
    const response = new Proxy({ success: false, error: 'Denied', code: 'FORBIDDEN' }, {});
    expect(await runAuthenticatedAction(() => Promise.resolve(response))).toBe(response);
    expect(mocks.write).toHaveBeenCalledTimes(1);
  });

  it('classifies what the second read of a refusal code throws', async () => {
    let reads = 0;
    const response = {
      success: false,
      error: 'Denied',
      get code() {
        if (reads++ > 0) throw new UnauthorizedError('Unauthorized');
        return 'FORBIDDEN';
      },
    };
    expect(await runAuthenticatedAction(() => Promise.resolve(response))).toMatchObject({
      success: false,
      code: 'UNAUTHORIZED',
    });
    expect(mocks.write).toHaveBeenCalledTimes(1);
  });

  it('passes through an unrelated missing referral without recording it', async () => {
    const response = { success: false, code: 'NOT_FOUND', error: 'Duplicate referral not found.' };
    expect(await runAuthenticatedAction(() => Promise.resolve(response))).toBe(response);
    expect(mocks.write).not.toHaveBeenCalled();
  });
});
