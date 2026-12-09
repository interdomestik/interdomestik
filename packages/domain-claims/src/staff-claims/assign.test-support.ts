// Shared harness for the assignment command suites: module mocks and a scripted tenant
// transaction recording lock, write and audit effects.
import { auditLog, claims, user, type TenantTransaction } from '@interdomestik/database';
import { claimLifecycleFieldsForStatus } from '@interdomestik/database/claim-lifecycle';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, expect, vi, type Mock } from 'vitest';

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: vi.fn(),
}));
const notifyAssignedMocks = vi.hoisted(() => vi.fn());
vi.mock('@interdomestik/domain-communications/notification-deliveries', () => ({
  enqueueClaimAssignedNotification: notifyAssignedMocks,
}));

export const runTransaction = vi.mocked(withTenantAuthority);
const pg = new PgDialect();
export const currentClaim = {
  ...claimLifecycleFieldsForStatus('submitted'),
  id: 'claim',
  staffId: null as string | null,
  assignedAt: null,
  assignedById: null,
  claimNumber: 'C-1',
  title: 'Car damage',
};

export function authority(role: string): TenantAuthority {
  return mintTestTenantAuthority('tenant-1', { role, userId: 'actor' });
}

/** What a scripted assignment transaction records. */
export type AssignmentTransaction = {
  effects: string[];
  claimReads: ReturnType<typeof pg.sqlToQuery>[];
  select: Mock;
  writes: Mock<(fields: Record<string, unknown>) => Record<string, unknown>>;
  audits: Mock<() => Promise<void>>;
  guard: Mock;
  commits: () => number;
};

export function useTransaction(
  options: {
    claim?: typeof currentClaim | null;
    target?: string | null;
    conflict?: boolean;
    failsAudit?: boolean;
  } = {}
): AssignmentTransaction {
  const effects: string[] = [];
  const claimReads: AssignmentTransaction['claimReads'] = [];
  const select = vi.fn(() => ({
    from: (table: unknown) => ({
      where: (where: Parameters<typeof pg.sqlToQuery>[0]) => ({
        for: (strength: string) => {
          effects.push(strength);
          const query = pg.sqlToQuery(where);
          expect(query.params).toContain('tenant-1');
          if (table === claims) {
            claimReads.push(query);
            const result = options.claim === undefined ? currentClaim : options.claim;
            return Promise.resolve(result ? [result] : []);
          }
          expect(table).toBe(user);
          expect(query.params).toContain('staff');
          return Promise.resolve(
            options.target === null ? [] : [{ id: options.target ?? 'assignee' }]
          );
        },
      }),
    }),
  }));
  const writes = vi.fn((fields: Record<string, unknown>) => fields);
  const guard = vi.fn();
  const audits = vi.fn(() => {
    effects.push('audit');
    if (options.failsAudit) return Promise.reject(new Error('Audit insert failed'));
    return Promise.resolve();
  });
  const tx = {
    select,
    update: vi.fn(() => ({
      set: (fields: Record<string, unknown>) => ({
        where: (where: Parameters<typeof pg.sqlToQuery>[0]) => ({
          returning: () => {
            guard(pg.sqlToQuery(where));
            effects.push('write');
            return Promise.resolve(options.conflict ? [] : [{ id: 'claim', ...writes(fields) }]);
          },
        }),
      }),
    })),
    insert: vi.fn((table: unknown) => {
      expect(table).toBe(auditLog);
      return { values: audits };
    }),
  };
  let commits = 0;
  runTransaction.mockImplementation(async (_authority, execute) => {
    const result = await execute(tx as unknown as TenantTransaction);
    commits++;
    return result;
  });
  return { effects, claimReads, select, writes, audits, guard, commits: () => commits };
}

/** Resets every mock before each case. */
export function useAssignmentHarness() {
  beforeEach(() => vi.resetAllMocks());
}

// vi.hoisted bindings cannot be exported directly; these aliases are the shared handles.
export const notifyAssigned: Mock = notifyAssignedMocks;
