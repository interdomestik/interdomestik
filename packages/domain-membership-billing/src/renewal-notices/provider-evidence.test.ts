import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { decideNoticeRecovery, readProviderEvidence, type ProviderStatusLookup } from './recovery';

const accepted = { kind: 'accepted', noticeId: 'notice-1', providerMessageId: 'msg-1' } as const;
const refused = {
  kind: 'not_accepted',
  noticeId: 'notice-1',
  basis: 'mail_log',
  reference: 'log-7',
} as const;
const ambiguous = { kind: 'ambiguous' } as const;

describe('readProviderEvidence', () => {
  const read = (answer: unknown) =>
    readProviderEvidence(
      { findByNoticeId: () => Promise.resolve(answer) } satisfies ProviderStatusLookup,
      'notice-1',
      1_000
    );

  it('turns an answer about this notice into evidence', async () => {
    await expect(
      read({ status: 'accepted', noticeId: 'notice-1', messageId: 'msg-1' })
    ).resolves.toEqual(accepted);
    await expect(
      read({ status: 'not_accepted', noticeId: 'notice-1', reference: 'log-7' })
    ).resolves.toEqual({ ...refused, basis: 'provider_status' });
  });

  it.each([
    ['an unknown status', { status: 'unknown' }],
    ['no answer', undefined],
    ['an empty object', {}],
    ['another notice', { status: 'accepted', noticeId: 'notice-2', messageId: 'msg-1' }],
    ['no message id', { status: 'accepted', noticeId: 'notice-1', messageId: '' }],
    ['no reference', { status: 'not_accepted', noticeId: 'notice-1' }],
    [
      'a refusal that also carries a message id',
      { status: 'not_accepted', noticeId: 'notice-1', reference: 'log-7', messageId: 'msg-1' },
    ],
    [
      'an acceptance that also denies it',
      { status: 'accepted', noticeId: 'notice-1', messageId: 'msg-1', accepted: false },
    ],
    [
      'an acceptance that also carries a refusal reference',
      { status: 'accepted', noticeId: 'notice-1', messageId: 'msg-1', reference: 'log-7' },
    ],
    [
      'an unknown status that also carries a message id',
      { status: 'unknown', noticeId: 'notice-1', messageId: 'msg-1' },
    ],
  ])('treats %s as ambiguous', async (_name, answer) => {
    await expect(read(answer)).resolves.toEqual(ambiguous);
  });

  it('treats a failed lookup as ambiguous', async () => {
    const findByNoticeId = vi.fn().mockRejectedValue(new Error('provider down'));
    await expect(readProviderEvidence({ findByNoticeId }, 'notice-1', 1_000)).resolves.toEqual(
      ambiguous
    );
    expect(findByNoticeId).toHaveBeenCalledExactlyOnceWith('notice-1', expect.any(AbortSignal));
  });

  describe('with a lookup that never answers', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('stops at the time limit, signals the lookup and reports ambiguous', async () => {
      let signal: AbortSignal | undefined;
      const lookup: ProviderStatusLookup = {
        findByNoticeId: (_id, given) => {
          signal = given;
          return new Promise(() => {});
        },
      };
      const evidence = readProviderEvidence(lookup, 'notice-1', 1_000);
      await vi.advanceTimersByTimeAsync(999);
      expect(signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(signal?.aborted).toBe(true);
      await expect(evidence).resolves.toEqual(ambiguous);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('with an answer after the time limit', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    const answers = [
      ['an acceptance', { status: 'accepted', noticeId: 'notice-1', messageId: 'msg-1' }],
      ['a refusal', { status: 'not_accepted', noticeId: 'notice-1', reference: 'log-7' }],
    ] as const;

    /** An administrator reports after the lease, so the evidence alone decides. */
    async function decideOn(lookup: ProviderStatusLookup) {
      const evidence = readProviderEvidence(lookup, 'notice-1', 1_000);
      await vi.advanceTimersByTimeAsync(1_000);
      return decideNoticeRecovery({
        notice: {
          id: 'notice-1',
          state: 'claimed',
          authorizedAt: 100,
          transportDeadline: 200,
          leaseUntil: 300,
          lastErrorCode: null,
        },
        evidence: await evidence,
        reporter: { kind: 'tenant_admin', userId: 'admin-1', evidenceRef: 'c-1', reason: 'Log' },
        databaseNow: 301,
      });
    }

    it.each(answers)('discards %s that the abort itself releases', async (_name, answer) => {
      const decision = await decideOn({
        findByNoticeId: (_id, signal) =>
          new Promise(resolve => signal.addEventListener('abort', () => resolve(answer))),
      });
      expect(decision).toEqual({ to: 'held', code: 'ambiguous' });
    });

    it.each(answers)('discards %s when the timer itself ran late', async (_name, answer) => {
      // A blocked process passes the limit before the timer can fire.
      const decision = await decideOn({
        findByNoticeId: () => {
          const passed = performance.now() + 1_000;
          vi.spyOn(performance, 'now').mockReturnValue(passed);
          return Promise.resolve(answer);
        },
      });
      expect(decision).toEqual({ to: 'held', code: 'ambiguous' });
    });
  });
});
