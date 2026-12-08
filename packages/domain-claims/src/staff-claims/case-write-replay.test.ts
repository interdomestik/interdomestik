import { commercialActionIdempotency, type TenantTransaction } from '@interdomestik/database';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

import {
  lookupCaseWriteReplay,
  recordCaseWriteReplay,
  type CaseWriteReplay,
} from './case-write-replay';

const pg = new PgDialect();
const actor = { tenantId: 'tenant-1', userId: 'staff-1' };
const replay: CaseWriteReplay = {
  action: 'staff-claims.save-escalation-agreement',
  idempotencyKey: 'key-1',
  requestFingerprintHash: 'hash-1',
  reusedKey: { success: false, error: 'reused', code: 'IDEMPOTENCY_KEY_REUSED' },
  inProgress: { success: false, error: 'pending', code: 'IDEMPOTENCY_IN_PROGRESS' },
};

function fakeTx(rows: unknown[], inserted: unknown[] = [{ id: 'r1' }]) {
  const wheres: ReturnType<typeof pg.sqlToQuery>[] = [];
  const values: unknown[] = [];
  const tx = {
    select: vi.fn(() => ({
      from: (table: unknown) => {
        expect(table).toBe(commercialActionIdempotency);
        return {
          where: (where: Parameters<typeof pg.sqlToQuery>[0]) => {
            wheres.push(pg.sqlToQuery(where));
            return { limit: () => Promise.resolve(rows) };
          },
        };
      },
    })),
    insert: vi.fn((table: unknown) => {
      expect(table).toBe(commercialActionIdempotency);
      return {
        values: (row: unknown) => {
          values.push(row);
          return {
            onConflictDoNothing: () => ({ returning: () => Promise.resolve(inserted) }),
          };
        },
      };
    }),
  };
  return { tx: tx as unknown as TenantTransaction, wheres, values, raw: tx };
}

const stored = (status: string, requestFingerprintHash = 'hash-1') => [
  { status, requestFingerprintHash, responsePayload: { success: true, data: { id: 'x' } } },
];

describe('case write replay', () => {
  it('touches nothing without a key', async () => {
    const { tx, raw } = fakeTx([]);
    expect(await lookupCaseWriteReplay(tx, actor, undefined)).toBeNull();
    await recordCaseWriteReplay(tx, actor, undefined, { success: true });
    expect(raw.select).not.toHaveBeenCalled();
    expect(raw.insert).not.toHaveBeenCalled();
  });

  it('looks the key up for this tenant and actor only', async () => {
    const { tx, wheres } = fakeTx([]);
    expect(await lookupCaseWriteReplay(tx, actor, replay)).toBeNull();
    expect(wheres[0].params).toEqual(
      expect.arrayContaining(['tenant-1', 'staff-1', replay.action, 'key-1'])
    );
  });

  it('replays a completed outcome and refuses a reused or pending key', async () => {
    expect(await lookupCaseWriteReplay(fakeTx(stored('completed')).tx, actor, replay)).toEqual({
      success: true,
      data: { id: 'x' },
    });
    expect(await lookupCaseWriteReplay(fakeTx(stored('pending')).tx, actor, replay)).toBe(
      replay.inProgress
    );
    expect(
      await lookupCaseWriteReplay(fakeTx(stored('completed', 'other')).tx, actor, replay)
    ).toBe(replay.reusedKey);
  });

  it('records a completed outcome and throws when the key is taken, rolling the write back', async () => {
    const recorded = fakeTx([]);
    await recordCaseWriteReplay(recorded.tx, actor, replay, { success: true });
    expect(recorded.values).toEqual([
      expect.objectContaining({
        tenantId: 'tenant-1',
        actorUserId: 'staff-1',
        action: replay.action,
        idempotencyKey: 'key-1',
        requestFingerprintHash: 'hash-1',
        responsePayload: { success: true },
        status: 'completed',
      }),
    ]);
    await expect(
      recordCaseWriteReplay(fakeTx([], []).tx, actor, replay, { success: true })
    ).rejects.toThrow('Idempotency key is already reserved for a different scope.');
  });
});
