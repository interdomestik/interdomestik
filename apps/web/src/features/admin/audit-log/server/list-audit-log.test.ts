import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { dayStart, listTenantAuditLog, nextDayStart } from './list-audit-log';

const dialect = new PgDialect();
// The day plus one is taken as a date, then read as local midnight, then moved to UTC.
const NEXT_MIDNIGHT =
  /\$\d+::date\)? \+ 1\)::timestamp\)? at time zone 'Europe\/Skopje'\)? at time zone 'UTC'/;
const START_OF_DAY = /\$\d+::date\)::timestamp at time zone 'Europe\/Skopje'\) at time zone 'UTC'/;
const render = (node: unknown) => dialect.sqlToQuery(node as never);

function fakeTx(rowsFor: (call: number) => unknown[]) {
  const calls: { fields?: Record<string, unknown>; where?: unknown; limit?: number }[] = [];
  const tx = {
    select(fields: Record<string, unknown>) {
      return chain({ fields });
    },
    selectDistinct(fields: Record<string, unknown>) {
      return chain({ fields });
    },
  };
  function chain(call: { fields?: Record<string, unknown>; where?: unknown; limit?: number }) {
    calls.push(call);
    const index = calls.length - 1;
    const api: Record<string, unknown> = {
      from: () => api,
      leftJoin: () => api,
      where: (value: unknown) => ((call.where = value), api),
      orderBy: () => api,
      limit: (value: number) => ((call.limit = value), Promise.resolve(rowsFor(index))),
    };
    return api;
  }
  return { tx: tx as never, calls };
}

const row = (n: number) => ({
  id: `a${n}`,
  createdAt: `2026-12-0${n}T08:00:00.000000Z`,
  sortAt: `2026-12-0${n}T08:00:00.000000Z`,
  actorId: 'u1',
  actorName: 'Lead',
  actorRole: 'admin',
  action: 'claim.status_changed',
  entityType: 'claim',
  entityId: 'c1',
  branchId: 'b1',
  branchName: 'Skopje',
});

describe('listTenantAuditLog', () => {
  it('never selects metadata or any content column', async () => {
    const { tx, calls } = fakeTx(() => []);
    await listTenantAuditLog(tx, { limit: 5 });
    expect(Object.keys(calls[0]?.fields ?? {}).sort()).toEqual([
      'action',
      'actorId',
      'actorName',
      'actorRole',
      'branchId',
      'branchName',
      'createdAt',
      'entityId',
      'entityType',
      'id',
      'sortAt',
    ]);
    expect(Object.keys(calls[0]?.fields ?? {})).not.toContain('metadata');
    expect(Object.keys(calls[1]?.fields ?? {})).toEqual(['action']);
  });

  it('scopes both reads to the session tenant, with filters bound as parameters', async () => {
    const { tx, calls } = fakeTx(() => []);
    await listTenantAuditLog(tx, {
      limit: 5,
      action: 'claim.status_changed',
      from: '2026-12-01',
      to: '2026-12-31',
      cursor: { createdAt: '2026-12-05T00:00:00.000000Z', id: 'z' },
    });
    for (const call of calls) {
      const { sql, params } = render(call.where);
      expect(sql).toContain('app.current_access_tenant_id');
      expect(sql).toContain('"tenant_id"');
      expect(params).not.toContain('tenant-b');
    }
    const { sql, params } = render(calls[0]?.where);
    expect(params).toEqual(
      expect.arrayContaining(['claim.status_changed', '2026-12-01', '2026-12-31', 'z'])
    );
    expect(sql).not.toContain('claim.status_changed');
  });

  it('returns only the projected fields and a cursor when another page exists', async () => {
    const rows = [row(3), row(2), row(1)];
    const { tx, calls } = fakeTx(i => (i === 0 ? rows : [{ action: 'a' }, { action: 'b' }]));
    const page = await listTenantAuditLog(tx, { limit: 2 });
    expect(calls[0]?.limit).toBe(3);
    expect(page.items).toHaveLength(2);
    expect(page.items[0]).not.toHaveProperty('sortAt');
    expect(page.items[0]).not.toHaveProperty('metadata');
    expect(page.cursor).toEqual({ createdAt: rows[1]?.sortAt, id: 'a2' });
    expect(page.actions).toEqual(['a', 'b']);
  });

  it('has no cursor on the last page and caps the page size at 50', async () => {
    const { tx, calls } = fakeTx(() => [row(1)]);
    const page = await listTenantAuditLog(tx, { limit: 500 });
    expect(page.cursor).toBeNull();
    expect(calls[0]?.limit).toBe(51);
  });

  it('bounds the inclusive to-day by the next local midnight, not by 24 hours', async () => {
    const { tx, calls } = fakeTx(() => []);
    await listTenantAuditLog(tx, { limit: 5, to: '2026-03-29' });
    const { sql, params } = render(calls[0]?.where);
    expect(sql).toMatch(NEXT_MIDNIGHT);
    expect(sql).not.toContain('interval');
    expect(params).toContain('2026-03-29');
  });
});

describe('local day bounds on the Europe/Skopje daylight saving days', () => {
  // The day is advanced in date space, so the zone conversion sees the next local midnight itself.
  // On 2026-03-29 the local day is 23 hours and on 2026-10-25 it is 25; the next midnight is
  // 2026-03-29T22:00Z and 2026-10-25T23:00Z, which "start + 24 hours" misses by an hour.
  it.each(['2026-03-29', '2026-10-25'])('advances %s as a date before applying the zone', day => {
    const next = render(nextDayStart(day));
    expect(next.sql).toMatch(NEXT_MIDNIGHT);
    expect(next.params).toEqual([day]);
    expect(next.sql).not.toContain('interval');
    const start = render(dayStart(day));
    expect(start.sql).toMatch(START_OF_DAY);
    expect(start.sql).not.toContain('+ 1');
    expect(start.params).toEqual([day]);
  });
});
