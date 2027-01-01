import { auditLog, leadPaymentAttempts } from '@interdomestik/database/schema';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  existing: vi.fn(),
  insertValues: vi.fn(),
  recordOnlySaleInTx: vi.fn(),
  update: vi.fn(),
  withTenantContext: vi.fn(),
}));

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.withTenantContext,
}));
vi.mock('@interdomestik/domain-membership-billing/payment-port-compose', async original => ({
  ...(await original<
    typeof import('@interdomestik/domain-membership-billing/payment-port-compose')
  >()),
  recordOnlySaleInTx: mocks.recordOnlySaleInTx,
}));
vi.mock('@interdomestik/database/pilot-switch', async original => ({
  ...(await original<typeof import('@interdomestik/database/pilot-switch')>()),
  assertNewSalesOpen: vi.fn(),
}));

import { startPayment } from './payment';

const macedonian = {
  id: 'sale-1',
  governingLaw: 'MK',
  listPriceMinor: 15_000n,
  priceCurrency: 'EUR',
  amountMkdMinor: 922_500n,
  rateQuote: 'MKD',
};
const kosovan = { ...macedonian, governingLaw: 'XK' };

const tx = {
  query: { memberLeads: { findFirst: () => Promise.resolve({ status: 'new' }) } },
  select: () => ({ from: () => ({ where: mocks.existing }) }),
  update: mocks.update,
  insert: (table: unknown) => ({
    values: (row: { id: string }) => {
      if (table === leadPaymentAttempts) mocks.insertValues(row);
      return { returning: () => Promise.resolve(table === auditLog ? [{ id: row.id }] : []) };
    },
  }),
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.existing.mockResolvedValue([]);
  mocks.update.mockReturnValue({
    set: () => ({ where: () => ({ returning: () => Promise.resolve([{ id: 'lead-1' }]) }) }),
  });
  mocks.withTenantContext.mockImplementation(
    async (_authority: unknown, work: (handle: typeof tx) => Promise<unknown>) => work(tx)
  );
});

describe('the money a lead payment takes from its sale', () => {
  const authority = mintTestTenantAuthority('tenant-1', {
    userId: 'agent-1',
    role: 'agent',
    branchId: 'branch-1',
    purpose: 'session',
  });
  const context = { authority, agentId: 'agent-1', branchId: 'branch-1' };
  const cash = {
    leadId: 'lead-1',
    planVersionId: 'version-1',
    termsVersion: 'terms-1',
    rateId: 'rate-1',
    amountMkdMinor: 922500n,
    channel: 'cash',
    operationKey: 'purchase-1',
  } as const;

  it('stores the frozen euro price for a Kosovo sale', async () => {
    mocks.recordOnlySaleInTx.mockResolvedValueOnce({ ok: true, sale: kosovan });
    await expect(
      startPayment(context, { ...cash, collectionCurrency: 'EUR' })
    ).resolves.toMatchObject({ ok: true });
    expect(mocks.insertValues).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ amount: 15_000, currency: 'EUR' })
    );
  });

  it.each([
    ['a Kosovo sale accepted in denar', kosovan, 'MKD'],
    ['a Macedonian sale accepted in euro', macedonian, 'EUR'],
    ['a sale under another law', { ...macedonian, governingLaw: 'AL' }, 'MKD'],
  ])('rolls back %s as a stale offer', async (_label, sale, collectionCurrency) => {
    mocks.recordOnlySaleInTx.mockResolvedValueOnce({ ok: true, sale });
    await expect(startPayment(context, { ...cash, collectionCurrency })).resolves.toEqual({
      ok: false,
      code: 'stale_offer',
    });
    // Only a transaction that fails takes the fresh sale and its charge back.
    await expect(mocks.withTenantContext.mock.results[0].value).rejects.toThrow();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.insertValues).not.toHaveBeenCalled();
  });

  it.each([
    ['another accepted currency', { amount: 922_500, currency: 'MKD' }, 'EUR'],
    ['a stored attempt in another currency', { amount: 922_500, currency: 'EUR' }, 'MKD'],
    ['a stored attempt of another amount', { amount: 15_000, currency: 'MKD' }, 'MKD'],
  ])('answers a replay with %s as a conflict', async (_label, stored, collectionCurrency) => {
    mocks.recordOnlySaleInTx.mockResolvedValueOnce({ ok: true, sale: macedonian });
    mocks.existing.mockResolvedValueOnce([{ id: 'first-attempt', status: 'pending', ...stored }]);
    await expect(startPayment(context, { ...cash, collectionCurrency })).resolves.toEqual({
      ok: false,
      code: 'conflict',
    });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.insertValues).not.toHaveBeenCalled();
  });

  it.each([undefined, 'USD', 'eur'])(
    'refuses the accepted currency %s before opening the transaction',
    async collectionCurrency => {
      await expect(startPayment(context, { ...cash, collectionCurrency })).rejects.toThrow();
      expect(mocks.withTenantContext).not.toHaveBeenCalled();
    }
  );

  it('measures the attempt range on the collected amount', async () => {
    const largest = 2_147_483_647n;
    const sell = (sale: typeof macedonian) => {
      mocks.recordOnlySaleInTx.mockResolvedValueOnce({ ok: true, sale });
      const collectionCurrency = sale.governingLaw === 'XK' ? 'EUR' : 'MKD';
      return startPayment(context, { ...cash, collectionCurrency });
    };
    await sell({ ...macedonian, amountMkdMinor: largest });
    await sell({ ...kosovan, listPriceMinor: largest, amountMkdMinor: largest * 61n });
    expect(mocks.insertValues.mock.calls.map(([row]) => [row.amount, row.currency])).toEqual([
      [2_147_483_647, 'MKD'],
      [2_147_483_647, 'EUR'],
    ]);
    const stale = { ok: false, code: 'stale_offer' };
    await expect(sell({ ...macedonian, amountMkdMinor: largest + 1n })).resolves.toEqual(stale);
    await expect(sell({ ...kosovan, listPriceMinor: largest + 1n })).resolves.toEqual(stale);
    for (const { value } of mocks.withTenantContext.mock.results.slice(2)) {
      await expect(value).rejects.toThrow();
    }
    expect(mocks.insertValues).toHaveBeenCalledTimes(2);
  });
});
