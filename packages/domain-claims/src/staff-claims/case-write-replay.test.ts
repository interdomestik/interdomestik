import { commercialActionIdempotency, type TenantTransaction } from '@interdomestik/database';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

import {
  beginCaseWriteKey,
  CaseWriteRollback,
  finishCaseWriteKey,
  peekCaseWriteKey,
  type CaseWriteReplay,
} from './case-write-replay';

const pg = new PgDialect();
const actor = { tenantId: 'tenant-1', userId: 'staff-1' };
const refusal = (code: string) => ({ success: false as const, error: code, code });
const replay: CaseWriteReplay = {
  action: 'staff-claims.save-escalation-agreement',
  idempotencyKey: 'key-1',
  requestFingerprintHash: 'hash-1',
  scopeConflict: refusal('IDEMPOTENCY_SCOPE_CONFLICT'),
  reusedKey: refusal('IDEMPOTENCY_KEY_REUSED'),
  inProgress: refusal('IDEMPOTENCY_IN_PROGRESS'),
};

/** A fake transaction: `inserted` is what the key insert returns, `own` what the actor's lookup finds. */
function fakeTx(options: { inserted?: unknown[]; own?: unknown[] } = {}) {
  const log: string[] = [];
  const wheres: ReturnType<typeof pg.sqlToQuery>[] = [];
  const values: unknown[] = [];
  const sets: unknown[] = [];
  const tx = {
    select: vi.fn(() => ({
      from: (table: unknown) => {
        expect(table).toBe(commercialActionIdempotency);
        return {
          where: (where: Parameters<typeof pg.sqlToQuery>[0]) => {
            log.push('select');
            wheres.push(pg.sqlToQuery(where));
            return { limit: () => Promise.resolve(options.own ?? []) };
          },
        };
      },
    })),
    insert: vi.fn(() => ({
      values: (row: unknown) => {
        log.push('insert');
        values.push(row);
        return {
          onConflictDoNothing: () => ({
            returning: () => Promise.resolve(options.inserted ?? [{ id: 'r1' }]),
          }),
        };
      },
    })),
    update: vi.fn(() => ({
      set: (row: unknown) => {
        log.push('update');
        sets.push(row);
        return { where: () => Promise.resolve() };
      },
    })),
  };
  return { tx: tx as unknown as TenantTransaction, log, wheres, values, sets };
}

const own = (status: string, requestFingerprintHash = 'hash-1') => [
  { status, requestFingerprintHash, responsePayload: { success: true, data: { id: 'x' } } },
];

describe('case write key', () => {
  it('touches nothing without a key', async () => {
    const fake = fakeTx();
    expect(await beginCaseWriteKey(fake.tx, actor, undefined)).toEqual({ done: false, key: null });
    expect(await peekCaseWriteKey(fake.tx, actor, undefined)).toBeNull();
    expect(await finishCaseWriteKey(fake.tx, null, { success: false }, {})).toEqual({
      success: false,
    });
    expect(fake.log).toEqual([]);
  });

  it('takes a fresh key as pending and completes it with the outcome', async () => {
    const fake = fakeTx();
    const start = await beginCaseWriteKey(fake.tx, actor, replay);
    expect(start).toEqual({ done: false, key: { actor, reservationId: 'r1' } });
    expect(fake.values[0]).toMatchObject({
      tenantId: 'tenant-1',
      actorUserId: 'staff-1',
      action: replay.action,
      idempotencyKey: 'key-1',
      requestFingerprintHash: 'hash-1',
      status: 'pending',
    });
    const key = start.done ? null : start.key;
    await finishCaseWriteKey(fake.tx, key, { success: true }, { success: true, data: 1 });
    expect(fake.sets[0]).toMatchObject({
      responsePayload: { success: true, data: 1 },
      status: 'completed',
    });
  });

  it('rolls back a failed write together with its key', async () => {
    const fake = fakeTx();
    const key = { actor, reservationId: 'r1' };
    await expect(
      finishCaseWriteKey(fake.tx, key, { success: false, error: 'scope' }, {})
    ).rejects.toBeInstanceOf(CaseWriteRollback);
    expect(fake.log).toEqual([]);
  });

  it.each([
    ['a completed own key replays', own('completed'), { success: true, data: { id: 'x' } }, true],
    ['an own key with other input is reuse', own('completed', 'other'), replay.reusedKey, false],
    ['an own pending key is in progress', own('pending'), replay.inProgress, false],
    ['a key held by another actor or tenant is a scope conflict', [], replay.scopeConflict, false],
  ])('%s, without a business write', async (_label, found, result, replayed) => {
    const fake = fakeTx({ inserted: [], own: found });
    expect(await beginCaseWriteKey(fake.tx, actor, replay)).toEqual({
      done: true,
      replayed,
      result,
    });
    expect(fake.log).toEqual(['insert', 'select']);
    expect(fake.wheres[0].params).toEqual(
      expect.arrayContaining(['tenant-1', 'staff-1', replay.action, 'key-1'])
    );
  });
});
