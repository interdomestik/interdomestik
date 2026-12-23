import { describe, expect, it } from 'vitest';

import { planPeriodNotices, type NoticeObligation, type NoticeSource } from './period-plan';

const today = '2027-03-10';

function source(overrides: Partial<NoticeSource> = {}): NoticeSource {
  return {
    kind: 'period',
    id: 'period-1',
    tenantId: 'tenant-a',
    memberUserId: 'member-1',
    firstCoveredDay: '2026-04-01',
    lastCoveredDay: '2027-03-31',
    ended: false,
    entityActive: true,
    ...overrides,
  };
}

function plan(
  sources: readonly NoticeSource[],
  existing: readonly NoticeObligation[] = [],
  day = today
) {
  return planPeriodNotices({ tenantId: 'tenant-a', today: day, sources, existing });
}

const planned = {
  source: { kind: 'period', id: 'period-1' },
  memberUserId: 'member-1',
  lastCoveredDay: '2027-03-31',
};

describe('planPeriodNotices', () => {
  it('plans one notice for a due membership', () => {
    expect(plan([source()])).toEqual({ planned: [planned], rejected: [], blocked: [] });
  });

  it('plans a membership whose account was never activated exactly like an activated one', () => {
    const never = { ...source(), activatedAt: null };
    const activated = { ...source(), activatedAt: '2026-04-02T09:00:00Z' };
    expect(plan([never])).toEqual({ planned: [planned], rejected: [], blocked: [] });
    expect(plan([activated])).toEqual(plan([never]));
  });

  it('plans on the last covered day and never after it', () => {
    expect(plan([source()], [], '2027-03-31').planned).toHaveLength(1);
    expect(plan([source()], [], '2027-04-01').planned).toEqual([]);
    expect(plan([source()], [], '2027-02-27').planned).toEqual([]);
  });

  it('plans one notice when two sources end on the same day, whatever their order', () => {
    const sources = [
      source({ kind: 'subscription', id: 'a-subscription' }),
      source({ id: 'period-2' }),
      source(),
    ];
    expect(plan(sources).planned).toEqual([planned]);
    expect(plan([...sources].reverse()).planned).toEqual([planned]);
  });

  it('falls back to the other source when one of two with the same end is not in force', () => {
    const subscription = source({ kind: 'subscription', id: 'sub-1' });
    expect(plan([source({ ended: true }), subscription]).planned).toEqual([
      { ...planned, source: { kind: 'subscription', id: 'sub-1' } },
    ]);
  });

  it('keeps different members and different last days apart', () => {
    const result = plan([
      source(),
      source({ id: 'period-2', memberUserId: 'member-2' }),
      source({ id: 'period-3', lastCoveredDay: '2027-04-05' }),
    ]);
    expect(result.planned.map(notice => notice.source.id)).toEqual([
      'period-1',
      'period-2',
      'period-3',
    ]);
  });

  it.each([
    ['an ended cover', { ended: true }],
    ['an inactive legal entity', { entityActive: false }],
    ['a period that has not started', { firstCoveredDay: '2027-03-11' }],
  ])('plans nothing for %s', (_name, overrides) => {
    expect(plan([source(overrides)])).toEqual({ planned: [], rejected: [], blocked: [] });
  });

  it.each(['queued', 'claimed', 'sent', 'failed'] as const)(
    'plans nothing while a %s notice holds the member and the day, whatever its source',
    state => {
      const held = { memberUserId: 'member-1', lastCoveredDay: '2027-03-31', state };
      expect(plan([source()], [held]).planned).toEqual([]);
    }
  );

  it('plans again once the earlier notice was skipped, unless another one still holds the day', () => {
    const skipped = {
      memberUserId: 'member-1',
      lastCoveredDay: '2027-03-31',
      state: 'skipped',
    } as const;
    expect(plan([source()], [skipped]).planned).toEqual([planned]);
    expect(plan([source()], [{ ...skipped, state: 'sent' }, skipped]).planned).toEqual([]);
  });

  it('is not blocked by the notice of another member or another last day', () => {
    const other = {
      lastCoveredDay: '2027-03-31',
      memberUserId: 'member-2',
      state: 'sent',
    } as const;
    const earlier = {
      lastCoveredDay: '2026-03-31',
      memberUserId: 'member-1',
      state: 'sent',
    } as const;
    expect(plan([source()], [other, earlier]).planned).toEqual([planned]);
  });

  it('reports an unusable source and still plans the others', () => {
    const result = plan([
      source({ id: 'foreign', tenantId: 'tenant-b' }),
      source({ id: 'no-such-day', lastCoveredDay: '2027-02-30' }),
      source({ id: 'no-such-start', firstCoveredDay: '' }),
      source({ id: 'reversed', firstCoveredDay: '2027-04-01' }),
      source(),
    ]);
    expect(result).toEqual({
      planned: [planned],
      rejected: [
        { source: { kind: 'period', id: 'foreign' }, code: 'wrong_tenant' },
        { source: { kind: 'period', id: 'no-such-day' }, code: 'invalid_days' },
        { source: { kind: 'period', id: 'no-such-start' }, code: 'invalid_days' },
        { source: { kind: 'period', id: 'reversed' }, code: 'invalid_days' },
      ],
      blocked: [],
    });
  });

  it('stops only the member whose existing notice has a day that cannot be matched', () => {
    const malformed = { memberUserId: 'member-1', state: 'sent' } as const;
    const other = source({ id: 'period-2', memberUserId: 'member-2' });
    for (const lastCoveredDay of ['2027-03-31T00:00:00.000Z', '2027-02-30', '']) {
      const existing = { ...malformed, lastCoveredDay };
      const result = plan(
        [source(), source({ id: 'later', lastCoveredDay: '2027-04-05' }), other],
        [existing, existing]
      );
      expect(result).toEqual({
        planned: [
          {
            source: { kind: 'period', id: 'period-2' },
            memberUserId: 'member-2',
            lastCoveredDay: '2027-03-31',
          },
        ],
        rejected: [],
        blocked: [{ memberUserId: 'member-1', code: 'invalid_notice_day' }],
      });
    }
  });

  it('reports a malformed existing day also when its member has nothing due', () => {
    const malformed = {
      memberUserId: 'member-9',
      lastCoveredDay: 'soon',
      state: 'failed',
    } as const;
    expect(plan([source()], [malformed])).toEqual({
      planned: [planned],
      rejected: [],
      blocked: [{ memberUserId: 'member-9', code: 'invalid_notice_day' }],
    });
  });

  it('refuses a run day that is not a civil date, even without sources', () => {
    expect(() => plan([], [], 'today')).toThrow(RangeError);
  });
});
