import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { isActionFailure } from '@/lib/safe-action.failure';
import { paymentCopy } from '@/lib/notifications/payment-notice';
import { inspect } from 'node:util';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approve,
  contextFor,
  ctx,
  hoisted,
  leadUpdates,
  row,
  verifiedCash,
} from './__tests__/verify-attempt.test-support';
// Install the transaction and sales mocks before loading the decision module.
import { SalesClosedError } from '@interdomestik/database/pilot-switch';
import { CashDecisionError, decideCash } from '@interdomestik/domain-leads/cash-decision';
import { verifyCashAttemptCore } from './verify-attempt';

describe('verifyCashAttemptCore approval', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.updates.length = 0;
    hoisted.decidedRows.mockResolvedValue([{ id: 'att-1' }]);
    hoisted.paidRows.mockResolvedValue([{ id: 'lead-1' }]);
    hoisted.assertNewSalesOpen.mockResolvedValue(undefined);
  });

  it('marks the lead paid, leaving conversion to mark it converted with its member', async () => {
    hoisted.selectRows.mockResolvedValue(row('pending'));
    hoisted.assertNewSalesOpen.mockImplementationOnce(() => {
      expect(hoisted.inTransaction).toBe(true);
      expect(hoisted.updates).toEqual([]);
    });
    hoisted.convertLeadToMember.mockResolvedValue({
      userId: 'usr-1',
      subscriptionId: 'sub-1',
      memberNumber: 'M-1',
    });

    const result = await verifyCashAttemptCore(ctx, approve);

    expect(leadUpdates().map(update => update.values.status)).toEqual(['paid']);
    expect(hoisted.assertNewSalesOpen).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      'tenant-1'
    );
    expect(hoisted.assertNewSalesOpen).toHaveBeenCalledBefore(hoisted.decidedRows);
    expect(hoisted.convertLeadToMember).toHaveBeenCalledWith(ctx.authority, verifiedCash);
    expect(result).toMatchObject({ success: true, memberNumber: 'M-1', userId: 'usr-1' });
  });

  it('refuses a pending card attempt as missing before any write', async () => {
    const card = row('pending', 'payment_pending', 'card');
    hoisted.selectRows.mockImplementation(() => {
      const predicate = new PgDialect().sqlToQuery(hoisted.selectWhere.mock.calls[0][0]);
      expect(predicate.sql).toBe(
        '("lead_payment_attempts"."id" = $1 and "lead_payment_attempts"."tenant_id" = $2 and "lead_payment_attempts"."method" = $3)'
      );
      expect(predicate.params).toEqual(['att-1', 'tenant-1', 'cash']);
      return card.filter(({ attempt }) => attempt.method === predicate.params[2]);
    });

    await expect(verifyCashAttemptCore(ctx, approve)).rejects.toMatchObject({
      code: 'FORBIDDEN',
      conceal: 'NOT_FOUND',
    });
    expect(hoisted.updates).toEqual([]);
    expect(hoisted.insertValues).not.toHaveBeenCalled();
    expect(hoisted.assertNewSalesOpen).not.toHaveBeenCalled();
    expect(hoisted.convertLeadToMember).not.toHaveBeenCalled();
  });

  it('returns CLOSED before changing the pending attempt, lead, or audit', async () => {
    hoisted.selectRows.mockResolvedValue(row('pending'));
    hoisted.assertNewSalesOpen.mockRejectedValue(new SalesClosedError());

    await expect(verifyCashAttemptCore(ctx, approve)).rejects.toMatchObject({ code: 'CLOSED' });
    expect(hoisted.updates).toEqual([]);
    expect(hoisted.insertValues).not.toHaveBeenCalled();
    expect(hoisted.convertLeadToMember).not.toHaveBeenCalled();
  });

  it('records a failed switch read and refuses approval without writes', async () => {
    const error = new Error('switch read failed');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    hoisted.selectRows.mockResolvedValue(row('pending'));
    hoisted.assertNewSalesOpen.mockRejectedValue(error);

    try {
      await expect(verifyCashAttemptCore(ctx, approve)).rejects.toMatchObject({ code: 'CLOSED' });
      expect(log).toHaveBeenCalledWith('Lead sales switch read failed', error);
      expect(hoisted.updates).toEqual([]);
      expect(hoisted.insertValues).not.toHaveBeenCalled();
      expect(hoisted.convertLeadToMember).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it('throws inside the approval transaction when no lead row changes and returns CONFLICT', async () => {
    hoisted.selectRows.mockResolvedValue(row('pending', 'cancelled'));
    hoisted.paidRows.mockResolvedValue([]);

    await expect(verifyCashAttemptCore(ctx, approve)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(hoisted.decidedRows).toHaveBeenCalledTimes(1);
    expect(hoisted.paidRows).toHaveBeenCalledTimes(1);
    expect(hoisted.rollback).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: 'CONFLICT' })
    );
    expect(hoisted.convertLeadToMember).not.toHaveBeenCalled();
  });

  it('retries a succeeded approval with the same evidence after sales close', async () => {
    hoisted.assertNewSalesOpen.mockRejectedValue(new SalesClosedError());
    hoisted.selectRows.mockResolvedValue(row('succeeded', 'paid'));
    hoisted.convertLeadToMember.mockResolvedValue({
      userId: 'usr-2',
      subscriptionId: 'sub-2',
      memberNumber: 'M-2',
    });

    const result = await verifyCashAttemptCore(ctx, approve);

    expect(hoisted.updates).toEqual([]);
    expect(hoisted.insertValues).not.toHaveBeenCalled();
    expect(hoisted.assertNewSalesOpen).not.toHaveBeenCalled();
    expect(hoisted.convertLeadToMember).toHaveBeenCalledWith(ctx.authority, verifiedCash);
    expect(result).toMatchObject({ success: true, userId: 'usr-2' });
  });

  it('reports an already converted lead as already approved', async () => {
    hoisted.selectRows.mockResolvedValue(row('succeeded', 'converted'));
    hoisted.convertLeadToMember.mockResolvedValue(null);

    const result = await verifyCashAttemptCore(ctx, approve);

    expect(result).toMatchObject({ success: true, message: 'Already approved' });
  });

  it('names the last covered day again when the answer to an approval was lost', async () => {
    hoisted.selectRows.mockResolvedValue(row('succeeded', 'converted'));
    hoisted.convertLeadToMember.mockResolvedValue(null);
    hoisted.readConvertedLastCoveredDay.mockResolvedValueOnce('2028-08-31');

    await expect(verifyCashAttemptCore(ctx, approve)).resolves.toMatchObject({
      success: true,
      lastCoveredDay: '2028-08-31',
    });
    expect(hoisted.readConvertedLastCoveredDay).toHaveBeenCalledWith(ctx.authority, {
      leadId: 'lead-1',
    });
  });

  it('names no day, and no failure, when the converted lead has no membership end', async () => {
    hoisted.selectRows.mockResolvedValue(row('succeeded', 'converted'));
    hoisted.convertLeadToMember.mockResolvedValue(null);
    hoisted.readConvertedLastCoveredDay.mockResolvedValueOnce(null);

    const result = await verifyCashAttemptCore(ctx, approve);
    expect(result).toMatchObject({ success: true, message: 'Already approved' });
    expect(result).not.toHaveProperty('lastCoveredDay');
    expect(result).not.toHaveProperty('lastCoveredDayRead');
  });

  it('keeps the approval and says so when the last covered day cannot be read', async () => {
    hoisted.selectRows.mockResolvedValue(row('succeeded', 'converted'));
    hoisted.convertLeadToMember.mockResolvedValue(null);
    const failure = Object.assign(new Error('params: member@example.test'), { code: '57014' });
    hoisted.readConvertedLastCoveredDay.mockRejectedValueOnce(failure);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const result = await verifyCashAttemptCore(ctx, approve);
      expect(result).toMatchObject({
        success: true,
        message: 'Already approved',
        lastCoveredDayRead: 'failed',
      });
      expect(result).not.toHaveProperty('lastCoveredDay');
      expect(result).not.toHaveProperty('fulfillment');
      // Recorded once with its cause, without the parameters of the failed query.
      expect(log).toHaveBeenCalledExactlyOnceWith(
        'Last covered day not read after an approval',
        expect.objectContaining({ cause: { name: 'Error', code: '57014' } })
      );
      expect(inspect(log.mock.calls)).not.toContain('member@example.test');
    } finally {
      log.mockRestore();
    }
  });

  it('allows a rejection while closed without converting', async () => {
    hoisted.selectRows.mockResolvedValue(row('pending'));
    hoisted.assertNewSalesOpen.mockRejectedValue(new SalesClosedError());

    await expect(
      verifyCashAttemptCore(ctx, { ...approve, decision: 'reject', note: 'no' })
    ).resolves.toMatchObject({ success: true, status: 'rejected' });

    expect(leadUpdates()).toEqual([]);
    expect(hoisted.assertNewSalesOpen).not.toHaveBeenCalled();
    expect(hoisted.convertLeadToMember).not.toHaveBeenCalled();
  });

  it('refuses decisions without an operations role or outside the staff branch', async () => {
    hoisted.selectRows.mockResolvedValue(row('pending'));
    for (const role of ['member', 'agent', 'auditor'])
      await expect(verifyCashAttemptCore(contextFor(role), approve)).rejects.toThrow(/Forbidden/);
    await expect(verifyCashAttemptCore(contextFor('staff', null), approve)).rejects.toMatchObject({
      code: 'FORBIDDEN',
      conceal: 'NOT_FOUND',
    });
    await expect(
      verifyCashAttemptCore(contextFor('staff', 'branch-2'), approve)
    ).rejects.toMatchObject({ code: 'FORBIDDEN', conceal: 'NOT_FOUND' });
    expect(hoisted.updates).toEqual([]);
    expect(hoisted.convertLeadToMember).not.toHaveBeenCalled();

    await verifyCashAttemptCore(contextFor('staff', 'branch-1'), approve);
    expect(hoisted.convertLeadToMember).toHaveBeenCalledTimes(1);
  });

  it('requires a same-tenant session even for a super admin before querying', async () => {
    const actor = { userId: 'staff-1', role: 'super_admin' };
    for (const authority of [
      mintTestTenantAuthority('tenant-1', { ...actor, purpose: 'test' }),
      mintTestTenantAuthority('tenant-1', {
        ...actor,
        purpose: 'session',
        accessTenantId: 'tenant-2',
      }),
    ]) {
      await expect(decideCash(authority, approve, paymentCopy)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    }
    expect(hoisted.selectFields).not.toHaveBeenCalled();
    expect(hoisted.updates).toEqual([]);
    expect(hoisted.insertValues).not.toHaveBeenCalled();
    hoisted.selectRows.mockResolvedValue(row('pending'));
    await expect(
      decideCash(
        mintTestTenantAuthority('tenant-1', { ...actor, purpose: 'session' }),
        approve,
        paymentCopy
      )
    ).resolves.toMatchObject({ status: 'succeeded' });
  });

  it('lets only one concurrent decision move the attempt; the loser converts nothing', async () => {
    const observed = row('pending');
    hoisted.selectRows.mockResolvedValue(observed);
    hoisted.decidedRows.mockResolvedValue([]);

    await expect(verifyCashAttemptCore(ctx, approve)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(hoisted.rollback).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: 'CONFLICT' })
    );
    expect(hoisted.rollback.mock.calls[0][0]).toBeInstanceOf(CashDecisionError);
    await expect(verifyCashAttemptCore(ctx, approve).catch(isActionFailure)).resolves.toBe(true);
    const dialect = new PgDialect();
    expect(hoisted.selectFields.mock.calls[0][0]).not.toHaveProperty('versionToken');
    expect(dialect.sqlToQuery(hoisted.selectFields.mock.calls[1][0].versionToken).sql).toBe(
      'to_char("lead_payment_attempts"."updated_at", \'YYYY-MM-DD HH24:MI:SS.US\')'
    );
    expect(dialect.sqlToQuery(hoisted.updateWhere.mock.calls[0][1])).toMatchObject({
      sql: '("lead_payment_attempts"."id" = $1 and "lead_payment_attempts"."tenant_id" = $2 and "lead_payment_attempts"."method" = $3 and "lead_payment_attempts"."status" = $4 and to_char("lead_payment_attempts"."updated_at", \'YYYY-MM-DD HH24:MI:SS.US\') = $5)',
      params: ['att-1', 'tenant-1', 'cash', 'pending', observed[0].versionToken],
    });
    expect(dialect.sqlToQuery(hoisted.updates[0].values.updatedAt as SQL).sql).toBe(
      'greatest(clock_timestamp(), "lead_payment_attempts"."updated_at" + interval \'1 microsecond\')'
    );
    expect(leadUpdates()).toEqual([]);
    expect(hoisted.insertValues).not.toHaveBeenCalled();
    expect(hoisted.convertLeadToMember).not.toHaveBeenCalled();
  });

  it('reports a pending membership setup when conversion fails', async () => {
    hoisted.selectRows.mockResolvedValue(row('pending'));
    hoisted.convertLeadToMember.mockRejectedValue(new Error('db down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await verifyCashAttemptCore(ctx, approve);

    expect(result).toMatchObject({ success: true, fulfillment: 'pending' });
  });
});
