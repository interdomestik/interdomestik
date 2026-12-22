import { describe, expect, it, vi } from 'vitest';

import type { NoticeObligation, NoticeSource } from './period-plan';
import {
  RENEWAL_NOTICE_SCHEDULE,
  runRenewalNoticeSchedule,
  type RenewalNoticeSchedulePorts,
} from './schedule';

function source(tenantId: string, overrides: Partial<NoticeSource> = {}): NoticeSource {
  return {
    kind: 'period',
    id: `${tenantId}-period`,
    tenantId,
    memberUserId: `${tenantId}-member`,
    firstCoveredDay: '2026-04-01',
    lastCoveredDay: '2027-03-31',
    ended: false,
    entityActive: true,
    ...overrides,
  };
}

/** A store in memory that keeps the unique key of the notice table: member and last day. */
function world(sources: NoticeSource[], now = '2027-02-28T08:00:00.000Z') {
  const rows = new Map<string, NoticeObligation[]>();
  const calls: string[] = [];
  const ports: RenewalNoticeSchedulePorts = {
    databaseNow: vi.fn(() => Promise.resolve(new Date(now))),
    listTenants: () => Promise.resolve(['tenant-a', 'tenant-b']),
    recoverHeld: tenantId => {
      calls.push(`recover ${tenantId}`);
      return Promise.resolve();
    },
    isEnabled: () => Promise.resolve(true),
    readFacts: tenantId =>
      Promise.resolve({
        sources: sources.filter(item => item.tenantId === tenantId),
        existing: [...(rows.get(tenantId) ?? [])],
      }),
    enqueue: (tenantId, planned) => {
      calls.push(`enqueue ${tenantId}`);
      const stored = rows.get(tenantId) ?? [];
      const fresh = planned.filter(
        notice =>
          !stored.some(
            row =>
              row.memberUserId === notice.memberUserId &&
              row.lastCoveredDay === notice.lastCoveredDay
          )
      );
      rows.set(tenantId, [
        ...stored,
        ...fresh.map(({ memberUserId, lastCoveredDay }) => ({
          memberUserId,
          lastCoveredDay,
          state: 'queued' as const,
        })),
      ]);
      return Promise.resolve(fresh.length);
    },
    deliver: tenantId => {
      calls.push(`deliver ${tenantId}`);
      return Promise.resolve();
    },
  };
  return { ports, rows, calls };
}

const both = () => [source('tenant-a'), source('tenant-b')];
const clean = (tenantId: string, queued: number) => ({
  tenantId,
  disabled: false,
  queued,
  failures: [],
});

describe('RENEWAL_NOTICE_SCHEDULE', () => {
  it('runs once a day in Skopje time, away from midnight and the clock change', () => {
    expect(RENEWAL_NOTICE_SCHEDULE).toEqual({
      id: 'membership-renewal-notices',
      cron: 'TZ=Europe/Skopje 0 9 * * *',
    });
  });
});

describe('runRenewalNoticeSchedule', () => {
  it('recovers, queues and delivers each tenant in turn on one database day', async () => {
    const { ports, calls } = world(both());
    await expect(runRenewalNoticeSchedule(ports)).resolves.toEqual({
      ok: true,
      today: '2027-02-28',
      tenants: [clean('tenant-a', 1), clean('tenant-b', 1)],
    });
    expect(calls).toEqual([
      'recover tenant-a',
      'enqueue tenant-a',
      'deliver tenant-a',
      'recover tenant-b',
      'enqueue tenant-b',
      'deliver tenant-b',
    ]);
    expect(ports.databaseNow).toHaveBeenCalledOnce();
  });

  it('takes the day from the database clock in Skopje', async () => {
    const before = world(both(), '2027-02-27T22:59:59.000Z');
    const from = world(both(), '2027-02-27T23:00:00.000Z');
    expect((await runRenewalNoticeSchedule(before.ports)).tenants[0]?.queued).toBe(0);
    expect((await runRenewalNoticeSchedule(from.ports)).tenants[0]?.queued).toBe(1);
  });

  it('queues nothing on a second run', async () => {
    const { ports, rows } = world(both());
    await runRenewalNoticeSchedule(ports);
    const second = await runRenewalNoticeSchedule(ports);
    expect(second.tenants).toEqual([clean('tenant-a', 0), clean('tenant-b', 0)]);
    expect(rows.get('tenant-a')).toHaveLength(1);
  });

  it('keeps its own tenant and day when the facts carry other ones', async () => {
    const { ports, rows } = world([source('tenant-a')], '2027-02-27T08:00:00.000Z');
    ports.listTenants = () => Promise.resolve(['tenant-a']);
    const read = ports.readFacts;
    ports.readFacts = async (tenantId, today) => {
      const facts = await read(tenantId, today);
      return Object.assign({ today: '2027-03-10', tenantId: 'tenant-b' }, facts);
    };
    const result = await runRenewalNoticeSchedule(ports);
    expect(result.tenants).toEqual([clean('tenant-a', 0)]);
    expect(rows.get('tenant-a')).toBeUndefined();
  });

  it('reports what the store inserted when two runs planned from the same facts', async () => {
    const { ports, rows } = world([source('tenant-a')]);
    ports.listTenants = () => Promise.resolve(['tenant-a']);
    const results = await Promise.all([
      runRenewalNoticeSchedule(ports),
      runRenewalNoticeSchedule(ports),
    ]);
    expect(
      results.map(run => run.tenants[0]?.queued).sort((a, b) => Number(a) - Number(b))
    ).toEqual([0, 1]);
    expect(rows.get('tenant-a')).toHaveLength(1);
  });

  it('with the switch closed still recovers, but queues and delivers nothing', async () => {
    const { ports, calls } = world(both());
    ports.isEnabled = tenantId => Promise.resolve(tenantId === 'tenant-b');
    const result = await runRenewalNoticeSchedule(ports);
    expect(result.ok).toBe(true);
    expect(result.tenants).toEqual([
      { ...clean('tenant-a', 0), disabled: true },
      clean('tenant-b', 1),
    ]);
    expect(calls).toEqual([
      'recover tenant-a',
      'recover tenant-b',
      'enqueue tenant-b',
      'deliver tenant-b',
    ]);
  });

  it.each(['recoverHeld', 'readFacts', 'enqueue', 'deliver'] as const)(
    'when %s fails for one tenant it records the cause, finishes the rest and is not ok',
    async port => {
      const { ports, calls } = world(both());
      const cause = new Error('database gone');
      const original = ports[port] as (...args: unknown[]) => Promise<unknown>;
      Object.assign(ports, {
        [port]: (tenantId: string, ...rest: unknown[]) =>
          tenantId === 'tenant-a' ? Promise.reject(cause) : original(tenantId, ...rest),
      });
      const step = {
        recoverHeld: 'recover',
        readFacts: 'queue',
        enqueue: 'queue',
        deliver: 'deliver',
      };
      const result = await runRenewalNoticeSchedule(ports);
      expect(result.ok).toBe(false);
      expect(result.tenants[0]?.failures).toEqual([{ step: step[port], cause }]);
      expect(result.tenants[1]).toEqual(clean('tenant-b', 1));
      // Notices queued by earlier runs are still delivered.
      if (port !== 'deliver') expect(calls).toContain('deliver tenant-a');
    }
  );

  it('sends nothing for a tenant whose switch cannot be read', async () => {
    const { ports, calls } = world([source('tenant-a')]);
    ports.listTenants = () => Promise.resolve(['tenant-a']);
    const cause = new Error('no setting');
    ports.isEnabled = () => Promise.reject(cause);
    await expect(runRenewalNoticeSchedule(ports)).resolves.toMatchObject({
      ok: false,
      tenants: [{ queued: 0, failures: [{ step: 'switch', cause }] }],
    });
    expect(calls).toEqual(['recover tenant-a']);
  });

  it('is not ok when a source had to be rejected, and still queues the others', async () => {
    const { ports } = world([
      source('tenant-a'),
      source('tenant-a', { id: 'broken', lastCoveredDay: '2027-02-30' }),
    ]);
    const result = await runRenewalNoticeSchedule(ports);
    expect(result.ok).toBe(false);
    expect(result.tenants[0]).toEqual({
      ...clean('tenant-a', 1),
      failures: [
        { step: 'queue', source: { kind: 'period', id: 'broken' }, cause: 'invalid_days' },
      ],
    });
  });

  it('is not ok when an existing notice day is malformed, and still queues the other members', async () => {
    const { ports, rows } = world([
      source('tenant-a'),
      source('tenant-a', { id: 'other', memberUserId: 'other-member' }),
    ]);
    ports.listTenants = () => Promise.resolve(['tenant-a']);
    rows.set('tenant-a', [
      { memberUserId: 'tenant-a-member', lastCoveredDay: '2027-03-31T00:00:00Z', state: 'sent' },
    ]);
    const result = await runRenewalNoticeSchedule(ports);
    expect(result.ok).toBe(false);
    expect(result.tenants).toEqual([
      {
        ...clean('tenant-a', 1),
        failures: [{ step: 'queue', memberUserId: 'tenant-a-member', cause: 'invalid_notice_day' }],
      },
    ]);
    expect(rows.get('tenant-a')?.map(row => row.memberUserId)).toEqual([
      'tenant-a-member',
      'other-member',
    ]);
  });

  it('fails as a whole when the tenants or the database day cannot be read', async () => {
    const tenants = world(both());
    tenants.ports.listTenants = () => Promise.reject(new Error('no tenants'));
    await expect(runRenewalNoticeSchedule(tenants.ports)).rejects.toThrow('no tenants');
    const clock = world(both(), 'no time');
    await expect(runRenewalNoticeSchedule(clock.ports)).rejects.toThrow(RangeError);
    expect(clock.calls).toEqual([]);
  });
});
