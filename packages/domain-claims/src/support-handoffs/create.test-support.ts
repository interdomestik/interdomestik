import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { vi, type Mock } from 'vitest';
import type { SupportHandoffSession } from './types';

// Matches Vitest's own Procedure so typed mocks stay callable and assignable like inferred ones.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MockFunction = Mock<(...args: any[]) => any>;

type MocksMocks = {
  and: MockFunction;
  claims: {
    branchId: string;
    createdAt: string;
    id: string;
    staffId: string;
    caseLifecycleState: string;
    recoveryLifecycleState: string;
    statusUpdatedAt: string;
    tenantId: string;
    updatedAt: string;
    userId: string;
  };
  db: {
    insert: MockFunction;
    select: MockFunction;
  };
  desc: MockFunction;
  eq: MockFunction;
  insertChain: {
    values: MockFunction;
  };
  insertValues: MockFunction;
  returning: MockFunction;
  stored: MockFunction;
  storedChain: { limit: MockFunction; where: MockFunction };
  logAuditEvent: MockFunction;
  selectChain: {
    from: MockFunction;
    limit: MockFunction;
    orderBy: MockFunction;
    where: MockFunction;
  };
  subscriptions: {
    branchId: string;
    createdAt: string;
    tenantId: string;
    userId: string;
  };
  supportHandoffs: Record<string, string>;
  withTenant: MockFunction;
  withTenantContext: MockFunction;
};

const mocks: MocksMocks = vi.hoisted(() => {
  const selectChain = {
    from: vi.fn(),
    limit: vi.fn(),
    orderBy: vi.fn(),
    where: vi.fn(),
  };
  // The rows that the insert really wrote; none when the id is taken.
  const returning = vi.fn();
  const insertValues = vi.fn(() => ({ onConflictDoNothing: () => ({ returning }) }));
  // What is stored under the id of the draft for this member.
  const stored = vi.fn();
  const storedChain = { limit: stored, where: vi.fn(() => ({ limit: stored })) };
  const insertChain = {
    values: insertValues,
  };

  return {
    and: vi.fn((...conditions) => ({ conditions, op: 'and' })),
    claims: {
      branchId: 'claims.branch_id',
      createdAt: 'claims.created_at',
      id: 'claims.id',
      staffId: 'claims.staff_id',
      caseLifecycleState: 'claims.case_lifecycle_state',
      recoveryLifecycleState: 'claims.recovery_lifecycle_state',
      statusUpdatedAt: 'claims.status_updated_at',
      tenantId: 'claims.tenant_id',
      updatedAt: 'claims.updated_at',
      userId: 'claims.user_id',
    },
    db: {
      insert: vi.fn(() => insertChain),
      select: vi.fn(() => selectChain),
    },
    desc: vi.fn(column => ({ column, op: 'desc' })),
    eq: vi.fn((left, right) => ({ left, op: 'eq', right })),
    insertChain,
    insertValues,
    returning,
    stored,
    storedChain,
    logAuditEvent: vi.fn(),
    selectChain,
    subscriptions: {
      branchId: 'subscriptions.branch_id',
      createdAt: 'subscriptions.created_at',
      tenantId: 'subscriptions.tenant_id',
      userId: 'subscriptions.user_id',
    },
    supportHandoffs: {
      claimId: 'support_handoffs.claim_id',
      contactPreference: 'support_handoffs.contact_preference',
      id: 'support_handoffs.id',
      memberId: 'support_handoffs.member_id',
      message: 'support_handoffs.message',
      subject: 'support_handoffs.subject',
      tenantId: 'support_handoffs.tenant_id',
    },
    withTenant: vi.fn((_tenantId, _column, condition) => ({ condition, scoped: true })),
    withTenantContext: vi.fn((_context, action) => action(mocks.db)),
  };
});

vi.mock('@interdomestik/database', () => ({
  claims: mocks.claims,
  db: mocks.db,
  desc: mocks.desc,
  eq: mocks.eq,
  subscriptions: mocks.subscriptions,
  supportHandoffs: mocks.supportHandoffs,
  withTenantContext: mocks.withTenantContext,
}));

vi.mock('@interdomestik/database/tenant-security', () => ({
  withTenant: mocks.withTenant,
}));

vi.mock('drizzle-orm', () => ({
  and: mocks.and,
  sql: vi.fn((strings, ...values) => ({ op: 'sql', strings, values })),
}));

export function memberSession(overrides: Partial<SupportHandoffSession['user']> = {}) {
  return {
    user: {
      branchId: 'branch-session',
      id: 'member-1',
      role: 'member',
      tenantId: 'tenant-1',
      ...overrides,
    },
  } as SupportHandoffSession;
}

export const operationId = '0b8f2f8e-2f43-4c55-9a53-0a3c5a6d7e81';

export const authority: TenantAuthority = mintTestTenantAuthority('tenant-1');

export const ownedClaimContext = {
  branchId: 'branch-claim',
  createdAt: new Date('2026-05-01T00:00:00.000Z'),
  id: 'claim-1',
  staffId: null,
  status: 'submitted',
  statusUpdatedAt: new Date('2026-05-01T00:00:00.000Z'),
  updatedAt: new Date('2026-05-01T00:00:00.000Z'),
} as const;

export { mocks };
