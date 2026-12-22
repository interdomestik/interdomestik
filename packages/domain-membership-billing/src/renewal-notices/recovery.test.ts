import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { planPeriodNotices } from './period-plan';
import {
  decideNoticeRecovery,
  readProviderEvidence,
  type DeliveryEvidence,
  type ProviderStatusLookup,
  type RecoverableNotice,
  type RecoveryReporter,
} from './recovery';

const authorizedAt = Date.parse('2027-02-28T08:00:00.000Z');
const transportDeadline = authorizedAt + 60_000;
const leaseUntil = authorizedAt + 600_000;
const later = leaseUntil + 1;

/** The worker authorized the send and was lost: no outcome is stored. */
function lostNotice(overrides: Partial<RecoverableNotice> = {}): RecoverableNotice {
  return {
    id: 'notice-1',
    state: 'claimed',
    authorizedAt,
    transportDeadline,
    leaseUntil,
    lastErrorCode: null,
    ...overrides,
  };
}

const accepted = { kind: 'accepted', noticeId: 'notice-1', providerMessageId: 'msg-1' } as const;
const stored = { kind: 'not_accepted', noticeId: 'notice-1', basis: 'stored_record' } as const;
const refused = {
  kind: 'not_accepted',
  noticeId: 'notice-1',
  basis: 'mail_log',
  reference: 'log-7',
} as const;
const ambiguous = { kind: 'ambiguous' } as const;

const worker: RecoveryReporter = { kind: 'scheduled_worker' };
const admin: RecoveryReporter = {
  kind: 'tenant_admin',
  userId: 'admin-1',
  evidenceRef: 'case-12',
  reason: 'Checked in the provider log',
};

function decide(
  notice: RecoverableNotice,
  evidence: DeliveryEvidence,
  reporter: RecoveryReporter = admin,
  databaseNow = later
) {
  return decideNoticeRecovery({ notice, evidence, reporter, databaseNow });
}

describe('decideNoticeRecovery', () => {
  it('finishes a notice as sent when the provider accepted it, for the worker and for staff', () => {
    expect(decide(lostNotice(), accepted, worker)).toEqual({ to: 'sent' });
    expect(decide(lostNotice(), accepted, admin)).toEqual({ to: 'sent' });
  });

  it('believes proven acceptance over a stored timeout or refusal', () => {
    for (const lastErrorCode of ['timeout', 'resend_rejected']) {
      expect(decide(lostNotice({ lastErrorCode }), accepted, worker)).toEqual({ to: 'sent' });
    }
  });

  it.each([
    ['its lease', leaseUntil],
    ['its transport deadline', transportDeadline],
    ['the authorization', authorizedAt],
  ])('changes nothing up to and including the end of %s', (_name, databaseNow) => {
    for (const evidence of [accepted, refused]) {
      expect(decide(lostNotice(), evidence, admin, databaseNow)).toEqual({
        to: 'held',
        code: 'still_in_flight',
      });
    }
  });

  it('waits for a transport deadline that lies after the lease', () => {
    const notice = lostNotice({ transportDeadline: leaseUntil + 10 });
    expect(decide(notice, accepted, admin, leaseUntil + 10).to).toBe('held');
    expect(decide(notice, accepted, admin, leaseUntil + 11).to).toBe('sent');
  });

  it('holds a notice whose authorization times are incomplete', () => {
    for (const missing of [{ leaseUntil: null }, { transportDeadline: null }]) {
      expect(decide(lostNotice(missing), accepted)).toEqual({
        to: 'held',
        code: 'still_in_flight',
      });
    }
  });

  it('holds a notice when a time cannot be compared', () => {
    const invalid = Number.NaN;
    for (const notice of [
      lostNotice({ leaseUntil: invalid }),
      lostNotice({ transportDeadline: invalid }),
    ]) {
      expect(decide(notice, refused)).toEqual({ to: 'held', code: 'still_in_flight' });
    }
    expect(decide(lostNotice(), refused, admin, invalid)).toEqual({
      to: 'held',
      code: 'still_in_flight',
    });
  });

  it('frees the day when an administrator proves that the provider did not accept', () => {
    expect(decide(lostNotice(), refused)).toEqual({ to: 'skipped' });
    expect(decide(lostNotice({ lastErrorCode: 'timeout' }), refused)).toEqual({ to: 'skipped' });
    expect(decide(lostNotice({ lastErrorCode: 'resend_rejected' }), stored)).toEqual({
      to: 'skipped',
    });
  });

  it.each([
    null,
    'timeout',
    'resend_ambiguous',
    'resend_unknown',
    'smtp_ambiguous',
    'email_failed',
  ])('does not take the stored code %s for a refusal', lastErrorCode => {
    expect(decide(lostNotice({ lastErrorCode }), stored)).toEqual({
      to: 'held',
      code: 'no_definite_refusal',
    });
  });

  it('never lets the scheduled worker free a day', () => {
    const rejected = lostNotice({ lastErrorCode: 'resend_rejected' });
    const failed = lostNotice({ state: 'failed', lastErrorCode: 'recipient_missing' });
    for (const [notice, evidence] of [
      [rejected, stored],
      [lostNotice(), refused],
      [failed, stored],
    ] as const) {
      expect(decide(notice, evidence, worker)).toEqual({
        to: 'held',
        code: 'administrator_required',
      });
    }
  });

  it('keeps an ambiguous answer held for everybody', () => {
    for (const reporter of [worker, admin]) {
      expect(decide(lostNotice(), ambiguous, reporter)).toEqual({ to: 'held', code: 'ambiguous' });
    }
  });

  it('refuses evidence about another notice', () => {
    for (const evidence of [accepted, refused]) {
      expect(decide(lostNotice(), { ...evidence, noticeId: 'notice-2' })).toEqual({
        to: 'held',
        code: 'evidence_mismatch',
      });
    }
  });

  it('refuses evidence without its reference', () => {
    expect(decide(lostNotice(), { ...accepted, providerMessageId: ' ' }).to).toBe('held');
    expect(decide(lostNotice(), { ...refused, reference: '' }).to).toBe('held');
  });

  it.each([{ userId: '' }, { evidenceRef: ' ' }, { reason: '' }])(
    'refuses an administrator report with %j',
    missing => {
      expect(decide(lostNotice(), accepted, { ...admin, ...missing })).toEqual({
        to: 'held',
        code: 'report_incomplete',
      });
    }
  );

  it('frees a failed notice on its stored failure record only', () => {
    // A failed notice was never authorized, so it has no authorization times.
    const failed = lostNotice({
      state: 'failed',
      authorizedAt: null,
      transportDeadline: null,
      leaseUntil: null,
      lastErrorCode: 'recipient_missing',
    });
    expect(decide(failed, stored)).toEqual({ to: 'skipped' });
    expect(decide({ ...failed, lastErrorCode: null }, stored).to).toBe('held');
    expect(decide(failed, accepted)).toEqual({ to: 'held', code: 'not_recoverable' });
    expect(decide(failed, refused)).toEqual({ to: 'held', code: 'not_recoverable' });
  });

  it.each([
    ['queued', lostNotice({ state: 'queued', authorizedAt: null })],
    ['claimed without authorization', lostNotice({ authorizedAt: null })],
    ['sent', lostNotice({ state: 'sent' })],
    ['skipped', lostNotice({ state: 'skipped' })],
  ])('never touches a notice that is %s', (_name, notice) => {
    for (const evidence of [accepted, refused, stored]) {
      expect(decide(notice, evidence)).toEqual({ to: 'held', code: 'not_recoverable' });
    }
  });
});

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

describe('a worker lost after the provider accepted', () => {
  const plannedAfter = (state: RecoverableNotice['state']) =>
    planPeriodNotices({
      tenantId: 'tenant-a',
      today: '2027-03-01',
      sources: [
        {
          kind: 'period',
          id: 'period-1',
          tenantId: 'tenant-a',
          memberUserId: 'member-1',
          firstCoveredDay: '2026-04-01',
          lastCoveredDay: '2027-03-31',
          ended: false,
          entityActive: true,
        },
      ],
      existing: [{ memberUserId: 'member-1', lastCoveredDay: '2027-03-31', state }],
    }).planned;

  it.each([
    ['proves acceptance', { status: 'accepted', noticeId: 'notice-1', messageId: 'm' }, 'sent'],
    ['does not know', { status: 'unknown' }, 'claimed'],
  ] as const)('plans no second notice when the lookup %s', async (_name, answer, expected) => {
    const notice = lostNotice();
    const evidence = await readProviderEvidence(
      { findByNoticeId: async () => answer },
      notice.id,
      1_000
    );
    const decision = decide(notice, evidence, worker);
    const state = decision.to === 'held' ? notice.state : decision.to;
    expect(state).toBe(expected);
    expect(plannedAfter(state)).toEqual([]);
  });

  it('plans the day again only after an administrator proved that nothing was accepted', () => {
    const decision = decide(lostNotice(), refused, admin);
    expect(decision).toEqual({ to: 'skipped' });
    expect(plannedAfter('skipped')).toHaveLength(1);
  });
});
