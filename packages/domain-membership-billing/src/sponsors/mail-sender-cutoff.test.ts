import { describe, expect, it, vi } from 'vitest';
import {
  accepted,
  deps,
  elapsed,
  fake,
  getAuthority,
  lease,
  now,
  refused,
  seedMail,
  sqlValue,
} from './mail-sender.test-support';
import { runSponsorMailOutbox } from './mail-sender';

const run = (d = deps()) => runSponsorMailOutbox(getAuthority(), d, { now, limit: 1 });
const origin = {
  target: { effectiveEnd: '2025-12-01T00:00:00.000Z', termEnd: '2026-01-01T00:00:00.000Z' },
};

function budget(dbAt: number, queryDelay: number | ((sample: number) => number) = 0) {
  let sample = 0;
  fake.answerClock = ({ sql, params }, filters) => {
    if (sql.includes('transaction_isolation')) return [{ isolation: 'read committed' }];
    if (!sql.includes('::float8')) {
      return sql.includes('clock_timestamp()')
        ? [{ at: new Date(dbAt + performance.now()).toISOString() }]
        : [];
    }
    const [source, roster] = params.map(value =>
      value === 'infinity' ? Number.POSITIVE_INFINITY : Date.parse(String(value))
    );
    const reserve = Number(/interval '(\d+) seconds'/u.exec(sql)?.[1]) * 1000;
    const exactLease = sql.includes('"lease_until"') ? Date.parse(String(filters[2])) : Number.NaN;
    const bound = Math.min(source, roster, exactLease - reserve);
    const remaining = bound - dbAt - performance.now();
    sample += 1;
    vi.advanceTimersByTime(typeof queryDelay === 'number' ? queryDelay : queryDelay(sample));
    return [{ remaining, rosterFirst: roster === bound }];
  };
}

function seedActivation(end: Date, attempts = 1) {
  const termStart = '2026-12-01T00:00:00.000Z';
  const entry = {
    id: 'e1',
    termId: 't1',
    userId: 'u1',
    conflictDecision: 'accepted',
    revokedAt: null,
    optedOutAt: null as string | null,
    startsAt: termStart,
    outcome: 'seated',
  };
  seedMail({
    row: { kind: 'activation', attempts },
    entry,
    coverage: [
      {
        userId: 'u1',
        entry,
        term: {
          id: 't1',
          sponsorId: 's1',
          termStart,
          termEnd: end.toISOString(),
          terminatedEffectiveAt: null,
          planId: 'p1',
          planKey: 'standard',
          legalEntityId: 'entity',
        },
        paidUntil: null,
        approvedDecisionId: 'r1',
        subscription: null,
      },
    ],
  });
  return entry;
}

describe('dispatch-time roster mail cutoff', () => {
  it.each([1, 2])(
    'keeps aged queued/reclaimed work at claim %s and terminally skips it',
    async attempts => {
      seedMail({ row: { attempts }, entry: origin });
      const d = deps();
      expect(await run(d)).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
      expect(d.sendMail).not.toHaveBeenCalled();
      expect(d.sendActivation).not.toHaveBeenCalled();
      expect(fake.writes).toHaveLength(3);
      expect(fake.writes.at(-1)).toMatchObject({
        state: 'skipped',
        leaseUntil: null,
        lastErrorCode: 'aged_mail',
      });
      expect(sqlValue(fake.writes.at(-1)?.terminalAt).sql).toBe('clock_timestamp()');
    }
  );

  it('sends an eligible attempt and suppresses retry after the age boundary', async () => {
    vi.setSystemTime(new Date(now.getTime() - 6000));
    seedMail({ entry: origin });
    budget(now.getTime() - 1);
    const d = deps();
    vi.mocked(d.sendMail).mockResolvedValueOnce(refused);
    expect(await run(d)).toEqual({ claimed: 1, outcomes: { queued: 1 } });
    expect(d.sendMail).toHaveBeenCalledWith(
      'current@example.test',
      expect.objectContaining({ html: expect.stringContaining('Company') }),
      expect.objectContaining({ id: lease.id, sendBy: 1 })
    );
    expect(fake.writes.at(-1)).toMatchObject({ state: 'queued' });
    budget(now.getTime() + 15 * 60_000);
    expect(await run(d)).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
    expect(d.sendMail).toHaveBeenCalledOnce();
    expect(fake.writes.at(-1)).toMatchObject({ state: 'skipped', lastErrorCode: 'aged_mail' });
  });

  it.each(['query', 'commit'] as const)(
    'charges %s time against DB age with a slow app wall clock',
    async delay => {
      vi.setSystemTime(new Date(now.getTime() - 6000));
      seedMail({ entry: origin });
      budget(now.getTime() - 1, sample => Number(delay === 'query' && sample === 2));
      fake.afterCommit = () => {
        if (delay === 'commit' && fake.writes.some(write => write.state === 'dispatching'))
          vi.advanceTimersByTime(1);
      };
      const d = deps();
      d.sendMail = vi.fn((_to, _template, handoff) =>
        Promise.resolve(handoff.canSend() ? accepted : elapsed)
      );
      expect(await run(d)).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
      expect(d.sendMail).not.toHaveBeenCalled();
      expect(fake.writes.some(write => write.state === 'dispatching')).toBe(delay === 'commit');
      expect(fake.writes.at(-1)).toMatchObject({ lastErrorCode: 'aged_mail' });
    }
  );

  it.each(['query', 'commit'] as const)(
    'closes activation issuance when %s reaches its source deadline',
    async delay => {
      vi.setSystemTime(new Date(now.getTime() - 6000));
      seedActivation(now);
      budget(now.getTime() - 1, delay === 'query' ? 1 : 0);
      let commits = 0;
      fake.afterCommit = () => {
        commits += 1;
        if (delay === 'commit' && commits === 2) vi.advanceTimersByTime(1);
      };
      const d = deps();
      expect(await run(d)).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
      expect(d.sendActivation).not.toHaveBeenCalled();
      expect(d.sendMail).not.toHaveBeenCalled();
      expect(fake.writes.some(write => write.state === 'dispatching')).toBe(false);
    }
  );

  it('reads a committed opt-out again after issuance and never calls the provider', async () => {
    const entry = seedActivation(new Date(now.getTime() + 60000));
    const d = deps();
    d.sendActivation = vi.fn(invite => {
      entry.optedOutAt = now.toISOString();
      return invite.deliver({
        to: invite.account.email,
        subject: 'Activation',
        html: '<p>Activation</p>',
        text: 'Activation',
        sendBy: invite.sendBy,
        canSend: () => true,
      });
    });
    expect(await run(d)).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
    expect(d.sendActivation).toHaveBeenCalledOnce();
    expect(d.sendMail).not.toHaveBeenCalled();
    expect(fake.writes.at(-1)).toMatchObject({ lastErrorCode: 'entry_opted_out' });
    expect(fake.writes.some(write => write.state === 'dispatching')).toBe(false);
  });

  it('backs off an unsent activation until the eighth claim fails', async () => {
    const d = deps();
    for (let attempts = 1; attempts <= 8; attempts += 1) {
      seedActivation(new Date(now.getTime() + 60_000), attempts);
      const state = attempts < 8 ? 'queued' : 'failed';
      expect(await run(d)).toEqual({ claimed: 1, outcomes: { [state]: 1 } });
      const finish = fake.writes.at(-1);
      expect(finish).toMatchObject({ state, lastErrorCode: 'render_failed', leaseUntil: null });
      if (attempts < 8) {
        expect(finish?.terminalAt).toBeNull();
        expect(sqlValue(finish?.nextAttemptAt)).toMatchObject({
          sql: "clock_timestamp() + $1 * interval '1 minute'",
          params: [15 * 2 ** (attempts - 1)],
        });
      } else {
        expect(finish?.nextAttemptAt).toBeUndefined();
        expect(sqlValue(finish?.terminalAt).sql).toBe('clock_timestamp()');
      }
    }
    expect(d.sendActivation).toHaveBeenCalledTimes(8);
    expect(d.sendMail).not.toHaveBeenCalled();
    expect(fake.writes.some(write => write.state === 'dispatching')).toBe(false);
  });

  it('expires an unsent activation whose request runs to the deadline', async () => {
    seedActivation(new Date(now.getTime() + 60_000));
    const d = deps();
    vi.mocked(d.sendActivation).mockImplementationOnce(({ sendBy }) => {
      vi.advanceTimersByTime(sendBy - performance.now());
      return Promise.resolve('unsent');
    });
    expect(await run(d)).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
    expect(fake.writes.at(-1)).toMatchObject({ state: 'skipped', lastErrorCode: 'expired' });
    expect(d.sendMail).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'refuses late provider entry and preserves an expired marker (%s)',
    async expired => {
      vi.setSystemTime(new Date(now.getTime() - 6000));
      seedMail({ entry: origin });
      budget(now.getTime() - 1);
      const write = fake.answerWrite;
      fake.answerWrite = values =>
        values.state === 'skipped' && expired ? [] : (write?.(values) ?? []);
      const provider = vi.fn();
      const d = deps();
      d.sendMail = vi.fn((_recipient, _input, handoff) => {
        expect(handoff.canSend()).toBe(true);
        vi.advanceTimersByTime(1);
        if (handoff.canSend()) provider();
        return Promise.resolve(elapsed);
      });
      expect(await run(d)).toEqual({
        claimed: 1,
        outcomes: { [expired ? 'unconfirmed' : 'skipped']: 1 },
      });
      expect(provider).not.toHaveBeenCalled();
      expect(fake.writes.some(values => values.state === 'dispatching')).toBe(true);
      if (expired) expect(d.reportError).toHaveBeenCalledWith('finish_write_failed');
    }
  );

  it('uses the exact lease less the five-second reserve in the DB clock domain', async () => {
    const dbAt = Date.parse(lease.leaseUntil) - 5000;
    vi.setSystemTime(new Date(dbAt - 6000));
    seedMail();
    budget(dbAt);
    const d = deps();
    expect(await run(d)).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
    expect(fake.writes.at(-1)).toMatchObject({ lastErrorCode: 'expired' });
    expect(d.sendMail).not.toHaveBeenCalled();
  });

  it.each(['repeatable read', Number.POSITIVE_INFINITY, Number.NaN])(
    'refuses invalid database context %s',
    async value => {
      seedMail();
      fake.answerClock = ({ sql }) => {
        if (sql.includes('transaction_isolation')) {
          return [{ isolation: typeof value === 'string' ? value : 'read committed' }];
        }
        if (sql.includes('::float8')) return [{ remaining: value, rosterFirst: false }];
        return [{ at: now.toISOString() }];
      };
      const d = deps();
      expect(await run(d)).toEqual({ claimed: 1, outcomes: { queued: 1 } });
      expect(fake.writes.at(-1)).toMatchObject({
        state: 'queued',
        lastErrorCode: 'facts_unavailable',
      });
      expect(d.reportError).toHaveBeenCalledExactlyOnceWith('prepare_failed');
      expect(d.sendMail).not.toHaveBeenCalled();
      expect(d.sendActivation).not.toHaveBeenCalled();
      expect(fake.writes.some(write => write.state === 'dispatching')).toBe(false);
    }
  );

  it('records missing origin facts as a retryable error without provider calls', async () => {
    const d = deps();
    seedMail({ entry: null });
    expect(await run(d)).toEqual({ claimed: 1, outcomes: { queued: 1 } });
    expect(fake.writes.at(-1)).toMatchObject({
      state: 'queued',
      lastErrorCode: 'facts_unavailable',
    });
    expect(d.reportError).toHaveBeenCalledWith('prepare_failed');
    expect(d.sendMail).not.toHaveBeenCalled();
  });
});
