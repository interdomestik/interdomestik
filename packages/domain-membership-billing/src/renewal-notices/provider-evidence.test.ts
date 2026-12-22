import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readProviderEvidence, type ProviderStatusLookup } from './recovery';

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
      { findByNoticeId: async () => answer } satisfies ProviderStatusLookup,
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
});
