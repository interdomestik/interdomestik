import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import { assertNewSalesOpen, SalesClosedError } from '@interdomestik/database/pilot-switch';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { issueOfficeBankInvoice } from './office-bank-invoice';
import { collectOfficeCash } from './office-cash-collection';
import { recordSaleInTx } from './record-sale-in-tx';

vi.mock('@interdomestik/database/free-start-drafts', () => ({
  withPrincipalTenantContext: vi.fn(),
}));
vi.mock('@interdomestik/database/pilot-switch', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database/pilot-switch')>()),
  assertNewSalesOpen: vi.fn(),
}));
vi.mock('./record-sale-in-tx', () => ({ recordSaleInTx: vi.fn() }));

const tenantId = 'tenant-1';
const officeId = 'office-1';
const userId = 'office-user';
const saleId = 'sale-1';

function session(role: 'staff' | 'tenant_admin') {
  return mintTestTenantAuthority(tenantId, {
    purpose: 'session',
    userId,
    role,
    branchId: officeId,
  });
}

function readOnlyTransaction(...rows: readonly unknown[][]) {
  const where = vi.fn<() => Promise<unknown[]>>();
  for (const row of rows) where.mockResolvedValueOnce(row);
  const select = vi.fn(() => ({ from: () => ({ where }) }));
  const writes = { execute: vi.fn(), insert: vi.fn() };
  const tx = { select, ...writes } as unknown as TenantTransaction;
  vi.mocked(withPrincipalTenantContext).mockImplementationOnce((_authority, run) => run(tx));
  return { tx, writes };
}

describe('office payment sale admission', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(assertNewSalesOpen).mockRejectedValue(new SalesClosedError());
  });

  it('refuses a new cash receipt for an existing sale while sales are closed', async () => {
    const { tx, writes } = readOnlyTransaction([]);
    type Recorded = Extract<Awaited<ReturnType<typeof recordSaleInTx>>, { ok: true }>;
    vi.mocked(recordSaleInTx).mockResolvedValueOnce({
      ok: true,
      sale: {
        id: saleId,
        soldBy: userId,
        branchId: officeId,
        voidedAt: null,
      } as Recorded['sale'],
    });
    const authority = session('staff');
    const sale = {
      buyer: { memberUserId: 'member-1' },
      planVersionId: 'plan-v1',
      rateId: 'rate-1',
      termsVersion: 'v1',
      amountMkdMinor: 100n,
      channel: 'cash',
      operationKey: 'collect-1',
    };

    await expect(
      collectOfficeCash(authority, { sale, fiscalSeries: 'FISCAL', fiscalNumber: '001' })
    ).resolves.toEqual({ ok: false, code: 'CLOSED' });
    expect(recordSaleInTx).toHaveBeenCalledExactlyOnceWith(tx, authority, sale, {
      id: userId,
      tenantId,
    });
    expect(assertNewSalesOpen).toHaveBeenCalledExactlyOnceWith(tx, tenantId);
    expect(writes.execute).not.toHaveBeenCalled();
    expect(writes.insert).not.toHaveBeenCalled();
  });

  it('refuses a new bank invoice for an existing sale while sales are closed', async () => {
    const { tx, writes } = readOnlyTransaction([{ id: saleId }], []);

    await expect(
      issueOfficeBankInvoice(session('tenant_admin'), { saleId, receivingAccountRef: 'OFFICE-MK' })
    ).resolves.toEqual({ ok: false, code: 'CLOSED' });
    expect(assertNewSalesOpen).toHaveBeenCalledExactlyOnceWith(tx, tenantId);
    expect(writes.execute).not.toHaveBeenCalled();
    expect(writes.insert).not.toHaveBeenCalled();
  });
});
