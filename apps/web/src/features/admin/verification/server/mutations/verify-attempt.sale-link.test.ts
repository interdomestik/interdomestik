import { beforeEach, describe, expect, it, vi } from 'vitest';
import { approve, ctx, hoisted, leadUpdates, row } from './__tests__/verify-attempt.test-support';
import { verifyCashAttemptCore } from './verify-attempt';

function unlinked(status: string, leadStatus?: string) {
  const [found] = row(status, leadStatus);
  return [{ ...found, attempt: { ...found.attempt, saleId: null } }];
}

describe('verifyCashAttemptCore without a linked sale', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.updates.length = 0;
    hoisted.decidedRows.mockResolvedValue([{ id: 'att-1' }]);
    hoisted.notify.mockResolvedValue({ success: true });
  });

  it.each([
    ['pending', 'payment_pending'],
    ['needs_info', 'payment_pending'],
    ['succeeded', 'paid'],
    ['succeeded', 'converted'],
  ])('refuses to approve a %s attempt of a %s lead and converts nothing', async (status, lead) => {
    hoisted.selectRows.mockResolvedValue(unlinked(status, lead));

    await expect(verifyCashAttemptCore(ctx, approve)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(hoisted.updates).toEqual([]);
    expect(hoisted.insertValues).not.toHaveBeenCalled();
    expect(hoisted.convertLeadToMember).not.toHaveBeenCalled();
  });

  it('refuses to approve when the linked sale is no longer live', async () => {
    const [found] = row('pending');
    hoisted.selectRows.mockResolvedValue([{ ...found, tier: undefined }]);

    await expect(verifyCashAttemptCore(ctx, approve)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(hoisted.updates).toEqual([]);
    expect(hoisted.convertLeadToMember).not.toHaveBeenCalled();
  });

  it.each([
    ['another sum', { listPriceMinor: 1001n }],
    ['another currency', { governingLaw: 'MK', amountMkdMinor: 1000n, rateQuote: 'MKD' }],
    ['a law without a cash rule', { governingLaw: 'AL' }],
  ])('refuses to approve when the sale asks for %s', async (_case, sale) => {
    const [found] = row('pending');
    hoisted.selectRows.mockResolvedValue([{ ...found, ...sale }]);

    await expect(verifyCashAttemptCore(ctx, approve)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(hoisted.updates).toEqual([]);
    expect(hoisted.convertLeadToMember).not.toHaveBeenCalled();
  });

  it('can still reject the attempt', async () => {
    hoisted.selectRows.mockResolvedValue(unlinked('pending'));

    await expect(
      verifyCashAttemptCore(ctx, { ...approve, decision: 'reject', note: 'no' })
    ).resolves.toMatchObject({ success: true, status: 'rejected' });
    expect(leadUpdates()).toEqual([]);
    expect(hoisted.convertLeadToMember).not.toHaveBeenCalled();
  });
});
