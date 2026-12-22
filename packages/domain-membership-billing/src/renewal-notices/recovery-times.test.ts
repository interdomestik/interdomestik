import { describe, expect, it, vi } from 'vitest';

import { decideNoticeRecovery, readProviderEvidence } from './recovery';

/** All four times lie well apart, so every numeric case below is over and may be decided. */
const times = { authorizedAt: 100, transportDeadline: 200, leaseUntil: 300, databaseNow: 301 };
type Times = Record<keyof typeof times, unknown>;

/** An adapter can hand over what the types forbid; the contract must not compare it. */
function decide(overrides: Partial<Times>, kind: 'accepted' | 'refused') {
  const { databaseNow, ...stored } = { ...times, ...overrides } as typeof times;
  return decideNoticeRecovery({
    notice: { id: 'notice-1', state: 'claimed', lastErrorCode: null, ...stored },
    evidence:
      kind === 'accepted'
        ? { kind: 'accepted', noticeId: 'notice-1', providerMessageId: 'msg-1' }
        : { kind: 'not_accepted', noticeId: 'notice-1', basis: 'mail_log', reference: 'log-7' },
    reporter:
      kind === 'accepted'
        ? { kind: 'scheduled_worker' }
        : { kind: 'tenant_admin', userId: 'admin-1', evidenceRef: 'case-12', reason: 'Log' },
    databaseNow,
  });
}

const fields = Object.keys(times) as (keyof typeof times)[];
const invalid = [
  ['a numeric string', (time: number) => String(time)],
  ['a Date', (time: number) => new Date(time)],
  ['false', () => false],
  ['true', () => true],
  ['Infinity', () => Number.POSITIVE_INFINITY],
  ['-Infinity', () => Number.NEGATIVE_INFINITY],
  ['NaN', () => Number.NaN],
  ['undefined', () => undefined],
] as const;
const cases = fields.flatMap(field =>
  invalid.map(([name, make]) => [field, name, make(times[field])] as const)
);
const inFlight = { to: 'held', code: 'still_in_flight' };

describe('the times of a recovery decision', () => {
  it('decides on four numbers', () => {
    expect(decide({}, 'accepted')).toEqual({ to: 'sent' });
    expect(decide({}, 'refused')).toEqual({ to: 'skipped' });
    expect(decide({ databaseNow: 300 }, 'accepted')).toEqual(inFlight);
    expect(decide({ databaseNow: 300 }, 'refused')).toEqual(inFlight);
  });

  it.each(cases)('holds the notice when %s is %s', (field, _name, value) => {
    expect(decide({ [field]: value }, 'accepted')).toEqual(inFlight);
    expect(decide({ [field]: value }, 'refused')).toEqual(inFlight);
  });

  it('does not compare two strings as text during a live lease', () => {
    const live = { leaseUntil: '1000', databaseNow: '900' };
    expect(decide(live, 'accepted')).toEqual(inFlight);
    expect(decide(live, 'refused')).toEqual(inFlight);
  });

  it.each(invalid)('frees no failed notice when the database time is %s', (_name, make) => {
    const failed = (databaseNow: unknown) =>
      decideNoticeRecovery({
        notice: {
          id: 'notice-1',
          state: 'failed',
          authorizedAt: null,
          transportDeadline: null,
          leaseUntil: null,
          lastErrorCode: 'recipient_missing',
        },
        evidence: { kind: 'not_accepted', noticeId: 'notice-1', basis: 'stored_record' },
        reporter: { kind: 'tenant_admin', userId: 'admin-1', evidenceRef: 'c-1', reason: 'Log' },
        databaseNow: databaseNow as number,
      });
    expect(failed(301)).toEqual({ to: 'skipped' });
    expect(failed(make(301))).toEqual(inFlight);
  });
});

describe('the time limit of a lookup', () => {
  it.each(invalid)('asks nothing and stays ambiguous when it is %s', async (_name, make) => {
    const findByNoticeId = vi.fn(async () => ({
      status: 'accepted',
      noticeId: 'notice-1',
      messageId: 'msg-1',
    }));
    await expect(
      readProviderEvidence({ findByNoticeId }, 'notice-1', make(1_000) as number)
    ).resolves.toEqual({ kind: 'ambiguous' });
    expect(findByNoticeId).not.toHaveBeenCalled();
  });
});
