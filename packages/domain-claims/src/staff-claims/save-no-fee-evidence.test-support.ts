import {
  auditLog,
  claimRecoveryNoFeeEvidence,
  claims,
  type TenantTransaction,
} from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, vi } from 'vitest';

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: vi.fn(),
}));
vi.mock('@interdomestik/domain-communications/server-error', () => ({
  reportServerError: vi.fn(),
}));

export const runTransaction = vi.mocked(withTenantAuthority);
const pg = new PgDialect();
type Where = Parameters<typeof pg.sqlToQuery>[0];
export const documentedAt = new Date('2026-12-01T10:00:00.000Z');
export const assignedClaim = {
  id: 'claim-1',
  tenantId: 'tenant-1',
  branchId: 'branch-a',
  staffId: 'staff-1',
};

export function staff(
  options: { tenantId?: string; branchId?: string | null; role?: string } = {}
): TenantAuthority {
  return mintTestTenantAuthority(options.tenantId ?? 'tenant-1', {
    userId: 'staff-1',
    role: options.role ?? 'staff',
    branchId: options.branchId === undefined ? 'branch-a' : options.branchId,
  });
}

/** A fake tenant transaction: effects are staged and become committed only if the body resolves. */
export function useTransaction(
  options: {
    claim?: typeof assignedClaim | null;
    previous?: string | null;
    failsAudit?: boolean;
    readBack?: { reasonCode: string; documentedAt: Date } | null;
  } = {}
) {
  const effects: string[] = [];
  const committed: string[] = [];
  const claimWheres: ReturnType<typeof pg.sqlToQuery>[] = [];
  const upserts: Array<{ values: Record<string, unknown>; conflict: { set: object } }> = [];
  const audits: Array<Record<string, unknown>> = [];
  let selectedColumns: string[] = [];

  const lockable = (table: unknown) => (where: Where) => ({
    for: (strength: string) => ({
      limit: () => {
        const query = pg.sqlToQuery(where);
        if (table === claims) {
          claimWheres.push(query);
          effects.push(`lock:claim:${strength}`);
          const row = options.claim === undefined ? assignedClaim : options.claim;
          return Promise.resolve(row ? [row] : []);
        }
        expect(table).toBe(claimRecoveryNoFeeEvidence);
        expect(query.params).toContain('tenant-1');
        effects.push(`lock:no-fee:${strength}`);
        return Promise.resolve(options.previous ? [{ reasonCode: options.previous }] : []);
      },
    }),
  });

  const tx = {
    select: vi.fn((columns: Record<string, unknown>) => {
      selectedColumns = Object.keys(columns);
      return {
        from: (table: unknown) => ({
          where: lockable(table),
          innerJoin: (joined: unknown) => {
            expect(joined).toBe(claims);
            return {
              where: (where: Where) => ({
                limit: () => {
                  claimWheres.push(pg.sqlToQuery(where));
                  effects.push('read');
                  const row = options.readBack === undefined ? null : options.readBack;
                  return Promise.resolve(row ? [{ ...row, reason: 'hidden', id: 'x' }] : []);
                },
              }),
            };
          },
        }),
      };
    }),
    insert: vi.fn((table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        if (table === auditLog) {
          effects.push('audit');
          audits.push(values);
          return options.failsAudit
            ? Promise.reject(new Error('audit insert failed'))
            : Promise.resolve();
        }
        expect(table).toBe(claimRecoveryNoFeeEvidence);
        return {
          onConflictDoUpdate: (conflict: { set: object }) => ({
            returning: () => {
              effects.push('upsert');
              upserts.push({ values, conflict });
              return Promise.resolve([{ reasonCode: values.reasonCode, documentedAt }]);
            },
          }),
        };
      },
    })),
  };

  runTransaction.mockImplementation(async (_authority, execute) => {
    const result = await execute(tx as unknown as TenantTransaction);
    committed.push(...effects);
    return result;
  });
  return {
    effects,
    committed,
    claimWheres,
    upserts,
    audits,
    selectedColumns: () => selectedColumns,
  };
}
