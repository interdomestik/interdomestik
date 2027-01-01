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

import { actionFailure, markTargetRefused, runAuthenticatedAction } from './safe-action';

describe('results of unmigrated handlers are read as they always were', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.write.mockResolvedValue({ ok: true });
    mocks.authorize.mockResolvedValue(authorizedSession(MEMBER_A));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  const claimTarget = {
    name: 'claims.updateDraft',
    target: { type: 'claim', from: 'claimId' },
    input: { claimId: 'c-1' },
  } as const;
  const codes = (...values: string[]) => ({
    success: false,
    error: 'Denied',
    get code() {
      return values.length > 1 ? values.shift() : values[0];
    },
  });

  it.each([
    ['a refusal code that reads otherwise the second time', codes('FORBIDDEN', 'CONFLICT'), 1],
    ['a missing case named by a getter', codes('NOT_FOUND'), 1],
    ['a missing case named by a proxy', new Proxy(codes('NOT_FOUND'), {}), 1],
    ['another code that would read as a refusal later', codes('CONFLICT', 'FORBIDDEN'), 0],
  ])('reads %s as often as before', async (_name, response, records) => {
    expect(await runAuthenticatedAction(() => Promise.resolve(response), claimTarget)).toBe(
      response
    );
    expect(mocks.write).toHaveBeenCalledTimes(records);
  });

  it('keeps a denial whose record fails with a framework signal', async () => {
    mocks.write.mockResolvedValue({ ok: false, error: new Error('NEXT_REDIRECT') });
    const response = { success: false, error: 'Claim not found' };
    const denied = () => Promise.resolve(markTargetRefused(response));
    expect(await runAuthenticatedAction(denied, claimTarget)).toBe(response);
    expect(mocks.capture).toHaveBeenCalledTimes(1);
  });

  it('records both targets when two requests answer with one shared failure', async () => {
    const shared = Object.freeze(actionFailure('VALIDATION_ERROR', 'Denied'));
    const answers = await Promise.all(
      ['case-a', 'case-b'].map(id =>
        runAuthenticatedAction(
          () => Promise.resolve(markTargetRefused(shared, { type: 'claim', id })),
          claimTarget
        )
      )
    );
    const denial = { success: false, error: 'Denied', code: 'VALIDATION_ERROR' };
    expect(answers).toMatchObject([denial, denial]);
    const subjects = mocks.write.mock.calls.map(([event]) => event.metadata.subject.id);
    expect(new Set(subjects)).toEqual(new Set(['case-a', 'case-b']));
    expect(subjects).toHaveLength(2);
  });

  it('answers a marked refusal with the very object, whatever its fields look like', async () => {
    const hidden = (value: unknown) => ({ value, enumerable: false });
    const response = Object.freeze(
      Object.defineProperties({ code: 'FORBIDDEN' } as { code: string; error: string }, {
        success: hidden(false),
        error: hidden('Denied'),
      })
    );
    const marked = markTargetRefused(response, { type: 'document', id: 'doc-a' });
    const answers = await Promise.all(
      [1, 2].map(() => runAuthenticatedAction(() => Promise.resolve(marked), claimTarget))
    );
    expect(answers[0]).toBe(response);
    expect(answers[1]).toBe(response);
    expect(mocks.write).toHaveBeenCalledTimes(2);
  });

  it('never reports what a result put in the place of its code', async () => {
    mocks.write.mockResolvedValue({ ok: false, error: new Error('insert failed') });
    const response = codes('FORBIDDEN', 'case-of-somebody');
    await runAuthenticatedAction(() => Promise.resolve(response), claimTarget);
    const reported = [...mocks.capture.mock.calls, ...vi.mocked(console.error).mock.calls];
    expect(reported).toHaveLength(2);
    expect(JSON.stringify(reported)).not.toContain('case-of-somebody');
  });

  it('adds no turn to a denial without a record', async () => {
    const response: Record<string, unknown> = { success: false, error: 'Denied' };
    Object.defineProperty(response, 'code', {
      get() {
        queueMicrotask(() => {
          // From here on it looks like a promise: whoever still waits for it does not get it back.
          Object.setPrototypeOf(response, Promise.prototype);
        });
        return 'CONFLICT';
      },
    });
    const answer = await runAuthenticatedAction(() => Promise.resolve(response));
    expect(answer).toMatchObject({ success: false, error: 'Denied' });
  });
});
