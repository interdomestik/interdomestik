import { describe, expect, it } from 'vitest';

import { planPeriodNotices } from './period-plan';
import {
  decideNoticeRecovery,
  readProviderEvidence,
  type DeliveryEvidence,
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

/** A failed notice as the database guard leaves it: never authorized, every time cleared. */
function failedNotice(overrides: Partial<RecoverableNotice> = {}): RecoverableNotice {
  return lostNotice({
    state: 'failed',
    authorizedAt: null,
    transportDeadline: null,
    leaseUntil: null,
    lastErrorCode: 'recipient_missing',
    ...overrides,
  });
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

  it('holds a notice when a time cannot be compared or the authorization lies ahead', () => {
    const invalid = Number.NaN;
    for (const notice of [
      lostNotice({ leaseUntil: invalid }),
      lostNotice({ transportDeadline: invalid }),
      lostNotice({ authorizedAt: invalid }),
      lostNotice({ authorizedAt: later + 1 }),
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
    for (const [notice, evidence] of [
      [rejected, stored],
      [lostNotice(), refused],
      [failedNotice(), stored],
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
    const failed = failedNotice();
    expect(decide(failed, stored)).toEqual({ to: 'skipped' });
    expect(decide({ ...failed, lastErrorCode: null }, stored).to).toBe('held');
    expect(decide(failed, accepted)).toEqual({ to: 'held', code: 'not_recoverable' });
    expect(decide(failed, refused)).toEqual({ to: 'held', code: 'not_recoverable' });
  });

  it.each([
    'resend_rejected',
    'resend_pre_acceptance',
    'smtp_pre_acceptance',
    'email_suppressed',
    'email_unconfigured',
    'transport_deadline_elapsed',
    'render_failed',
    'recipient_missing',
    'recipient_unverified',
    'recipient_locale_unavailable',
    'recipient_changed',
    'lease_expired',
  ])('frees a failed notice on the definite cause %s', lastErrorCode => {
    expect(decide(failedNotice({ lastErrorCode }), stored)).toEqual({ to: 'skipped' });
  });

  it.each(['', ' ', 'timeout', 'resend_ambiguous', 'email_failed', 'cancelled', 'other'])(
    'holds a failed notice whose stored cause is "%s"',
    lastErrorCode => {
      expect(decide(failedNotice({ lastErrorCode }), stored)).toEqual({
        to: 'held',
        code: 'no_definite_refusal',
      });
    }
  );

  it.each([{ authorizedAt }, { transportDeadline }, { leaseUntil }])(
    'holds a failed notice that still carries %j, also after every deadline',
    contradiction => {
      for (const databaseNow of [authorizedAt + 1, later]) {
        expect(decide(failedNotice(contradiction), stored, admin, databaseNow)).toEqual({
          to: 'held',
          code: 'no_definite_refusal',
        });
      }
    }
  );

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
      { findByNoticeId: () => Promise.resolve(answer) },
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
