import type { TenantTransaction } from '@interdomestik/database';
import { assertNewSalesOpen, SalesClosedError } from '@interdomestik/database/pilot-switch';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { DrizzleQueryError, sql, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { recordOnlySaleInTx, recordSale } from './record-sale';
import { recordSaleInTx } from './record-sale-in-tx';
import { claimSale, SaleInputRefusal } from './sale-claim';

vi.mock('@interdomestik/database/pilot-switch', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database/pilot-switch')>()),
  assertNewSalesOpen: vi.fn(),
}));
vi.mock('@interdomestik/database/tenant-authority', () => ({ readTenantAuthority: vi.fn() }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: vi.fn(),
}));

const actor = { id: 'seller-1', tenantId: 'tenant-1' };
const role = 'tenant_admin';
const input = {
  buyer: { memberUserId: 'member-1' },
  planVersionId: 'version-1',
  termsVersion: 'v1',
  rateId: 'rate-1',
  amountMkdMinor: 100n,
  channel: 'cash',
  operationKey: 'operation-1',
};
const claimsCheck = 'membership_sale_claims_operation_key_check';
const salesCheck = 'membership_sales_operation_key_check';
const issues = { operationKey: 'too_big' };

function postgresError(code: string, constraintName: string) {
  return Object.assign(new Error('Synthetic PostgreSQL error'), {
    code,
    constraint_name: constraintName,
  });
}

function claimTransaction(error?: Error) {
  const returning = error ? vi.fn().mockRejectedValue(error) : vi.fn().mockResolvedValue([]);
  const insert = vi.fn().mockReturnValue({
    values: vi.fn().mockReturnValue({
      onConflictDoNothing: vi.fn().mockReturnValue({ returning }),
    }),
  });
  const transaction = vi.fn((run: (tx: { insert: typeof insert }) => Promise<unknown>) =>
    run({ insert })
  );
  const execute = vi
    .fn<(query: SQL) => Promise<unknown>>()
    .mockResolvedValueOnce([
      { isolation: 'read committed', home: actor.tenantId, access: actor.tenantId, role },
    ]);
  const select = vi.fn().mockReturnValue({
    from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([{ branchId: null }]) }),
  });
  const tx = { transaction, execute, select } as unknown as TenantTransaction;
  return { tx, transaction, execute, insert, select };
}

describe('claimSale database errors', () => {
  it.each([claimsCheck, salesCheck])('maps the named CHECK %s to a typed refusal', async name => {
    const error = new DrizzleQueryError('insert', [], postgresError('23514', name));
    const { tx, transaction, insert } = claimTransaction(error);
    const claim = claimSale(tx, actor.tenantId, input.operationKey, sql`'test-digest'`);

    await expect(claim).rejects.toBeInstanceOf(SaleInputRefusal);
    await expect(claim).rejects.toMatchObject({ issues });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it.each([
    postgresError('23514', 'membership_sale_claims_hash_check'),
    postgresError('23505', claimsCheck),
  ])('rethrows $code for $constraint_name unchanged', async cause => {
    const error = new DrizzleQueryError('insert', [], cause);
    const { tx } = claimTransaction(error);

    await expect(
      claimSale(tx, actor.tenantId, input.operationKey, sql`'test-digest'`)
    ).rejects.toBe(error);
  });
});

describe('sale command database refusal', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(readTenantAuthority).mockReturnValue({
      purpose: 'session',
      tenantId: actor.tenantId,
      accessTenantId: actor.tenantId,
      principal: { userId: actor.id, role, branchId: null, agentId: null },
      expiresAtMs: Number.MAX_SAFE_INTEGER,
    });
  });

  it.each([
    [recordOnlySaleInTx, 'no key update'],
    [recordSaleInTx, 'share'],
  ] as const)('%p requests the %s lead replay lock after the claim', async (record, lock) => {
    const { tx, select, insert } = claimTransaction();
    const leadId = 'lead-1';
    const lead = { agentId: actor.id, branchId: null, coverageUserId: null };
    const forLock = vi.fn().mockResolvedValue([lead]);
    const sale = { id: 'sale-1', buyerKind: 'lead', leadId, requestHash: 'digest' };
    const preflight = Promise.resolve([lead]);
    select
      .mockReturnValueOnce({ from: () => ({ where: () => preflight }) })
      .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([sale]) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ for: forLock }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ matches: true }]) }) });

    const authority = mintTestTenantAuthority(actor.tenantId);
    await expect(record(tx, authority, { ...input, buyer: { leadId } }, actor)).resolves.toEqual({
      ok: true,
      sale: { id: sale.id, buyerKind: 'lead', leadId },
    });
    expect(forLock).toHaveBeenCalledExactlyOnceWith(lock);
    expect(insert).toHaveBeenCalledBefore(forLock);
  });

  it.each(['recordSale', 'recordSaleInTx'])(
    '%s returns the exact refusal after rolling back the sale',
    async entry => {
      const { tx, execute } = claimTransaction(postgresError('23514', claimsCheck));
      const authority = mintTestTenantAuthority(actor.tenantId);
      vi.mocked(withTenantAuthority).mockImplementationOnce(async (_authority, run) => run(tx));
      const result =
        entry === 'recordSale'
          ? await recordSale(authority, input, actor)
          : await recordSaleInTx(tx, authority, input, actor);

      expect(result).toStrictEqual({ ok: false, code: 'invalid', issues });
      const dialect = new PgDialect();
      expect(execute.mock.calls.map(([query]) => dialect.sqlToQuery(query).sql)).toEqual([
        expect.stringContaining("current_setting('transaction_isolation')"),
        'savepoint wp07_sale',
        'set constraints public.membership_claims_require_sale deferred',
        'rollback to savepoint wp07_sale',
        'release savepoint wp07_sale',
      ]);
    }
  );

  it('refuses a fresh sale as CLOSED through the public recordSale command without a claim or a sale', async () => {
    vi.mocked(assertNewSalesOpen).mockRejectedValueOnce(new SalesClosedError());
    const { tx, transaction, execute, insert } = claimTransaction(new Error('unused'));
    const replayInsert = vi.fn();
    const replaySelect = vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([]) }),
    });
    transaction.mockImplementation(run =>
      run({ insert: replayInsert, select: replaySelect } as never)
    );
    const authority = mintTestTenantAuthority(actor.tenantId);
    vi.mocked(withTenantAuthority).mockImplementationOnce(async (_authority, run) => run(tx));

    await expect(recordSale(authority, input, actor)).resolves.toStrictEqual({
      ok: false,
      code: 'CLOSED',
    });
    expect(assertNewSalesOpen).toHaveBeenCalledExactlyOnceWith(tx, actor.tenantId);
    expect(insert).not.toHaveBeenCalled();
    expect(replayInsert).not.toHaveBeenCalled();
    const dialect = new PgDialect();
    const statements = execute.mock.calls.map(([query]) => dialect.sqlToQuery(query).sql);
    expect(statements.join('\n')).not.toContain('membership_try_insert_individual_sale');
  });

  it('propagates a switch database error without claiming or replaying a sale', async () => {
    const dbError = new Error('Synthetic settings read failure');
    vi.mocked(assertNewSalesOpen).mockRejectedValueOnce(dbError);
    const { tx, transaction, execute } = claimTransaction(dbError);
    const authority = mintTestTenantAuthority(actor.tenantId);
    vi.mocked(withTenantAuthority).mockImplementationOnce(async (_authority, run) => run(tx));

    await expect(recordSale(authority, input, actor)).rejects.toBe(dbError);
    expect(assertNewSalesOpen).toHaveBeenCalledExactlyOnceWith(tx, actor.tenantId);
    expect(transaction).not.toHaveBeenCalled();
    expect(tx.select).toHaveBeenCalledTimes(1);
    const dialect = new PgDialect();
    expect(execute.mock.calls.map(([query]) => dialect.sqlToQuery(query).sql)).toEqual([
      expect.stringContaining("current_setting('transaction_isolation')"),
      'savepoint wp07_sale',
      'set constraints public.membership_claims_require_sale deferred',
      'rollback to savepoint wp07_sale',
      'release savepoint wp07_sale',
    ]);
  });
});
