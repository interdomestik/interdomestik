import '@/test/tenant-transaction.test-support';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { beforeEach, expect, vi } from 'vitest';

import { opsActionBoundaryMocks } from './ops-assignment.test-fixture';

// Exercises the real ops action guards (action-helpers + ops-action-outcome) with only the
// session/headers/cache boundary, the tenant transaction factory and the canonical transition
// command replaced. This is source-level evidence, not restricted-role/RLS/rollback proof.
const directDb = vi.hoisted(() => vi.fn());
const mocks = { ...opsActionBoundaryMocks, directDb };
vi.mock('@interdomestik/database', async importOriginal => {
  const actual = await importOriginal<typeof import('@interdomestik/database')>();
  const forbidden = (path: string) => () => {
    directDb(path);
    throw new Error(`ambient db.${path} must not be used`);
  };
  return {
    ...actual,
    // Ambient pooled access outside the tenant transaction is never acceptable here.
    db: {
      insert: forbidden('insert'),
      query: {
        auditLog: { findFirst: forbidden('query.auditLog') },
        claims: { findFirst: forbidden('query.claims') },
      },
      select: forbidden('select'),
      transaction: forbidden('transaction'),
      update: forbidden('update'),
    },
    withTenantContext: opsActionBoundaryMocks.withTenantContext,
  };
});
vi.mock('./ops-status-action', () => ({ updateStatusAction: vi.fn() }));
vi.mock('./ops-assignment-action', () => ({
  assignOwnerAction: vi.fn(),
  unassignOwnerAction: vi.fn(),
}));

import { markSlaAcknowledged, sendMemberReminder } from './ops-actions';

type Effect = Readonly<{ kind: string; table?: unknown; values?: Record<string, unknown> }>;
type TxOptions = Readonly<{
  claim?: Record<string, unknown> | null;
  failInsertInto?: unknown;
  lastReminderAt?: Date;
  lockedRows?: number;
}>;

const ACTIVE_CLAIM = {
  caseLifecycleState: 'evaluation',
  claimNumber: 'SYN-0001',
  id: 'claim-1',
  lifecycleVersion: 3,
  recoveryLifecycleState: 'not_started',
  staffId: 'staff-9',
  status: 'evaluation',
  tenantId: 'tenant-mk',
};
export const TERMINAL_CLAIM = {
  ...ACTIVE_CLAIM,
  caseLifecycleState: 'resolved',
  recoveryLifecycleState: 'resolved',
  status: 'resolved',
};
const SQL_WITH_PII = 'insert into "claim_messages" ($1) params: jane.member@example.test';
export const SAFE_FAILURE = { success: false, error: 'Action failed. Please try again.' };

function makeTenantTx(options: TxOptions = {}) {
  const effects: Effect[] = [];
  const claimConditions = { lock: [] as unknown[], read: [] as unknown[] };
  const claim = options.claim === undefined ? ACTIVE_CLAIM : options.claim;
  const lockChain = {
    for: async (strength: string) => {
      effects.push({ kind: `lock:${strength}` });
      return Array.from({ length: options.lockedRows ?? 1 }, () => ({ id: 'claim-1' }));
    },
    from: () => lockChain,
    limit: () => lockChain,
    where: (condition: unknown) => {
      claimConditions.lock.push(condition);
      return lockChain;
    },
  };
  const tx = {
    insert: (table: unknown) => ({
      values: async (values: Record<string, unknown>) => {
        if (table === options.failInsertInto) throw new Error(SQL_WITH_PII);
        effects.push({ kind: 'insert', table, values });
      },
    }),
    query: {
      auditLog: {
        findFirst: async () => {
          effects.push({ kind: 'read:lastReminder' });
          return options.lastReminderAt ? { createdAt: options.lastReminderAt } : undefined;
        },
      },
      claims: {
        findFirst: async ({ where }: { where: unknown }) => {
          claimConditions.read.push(where);
          effects.push({ kind: 'read:claim' });
          return claim ?? undefined;
        },
      },
    },
    select: () => lockChain,
  };
  return { effects, tx, claimConditions };
}

export let tenant = makeTenantTx();

export function useTenantTx(options: TxOptions) {
  tenant = makeTenantTx(options);
}

export function signIn(user: Record<string, unknown>) {
  mocks.getSession.mockResolvedValue({ user: { id: 'actor-1', tenantId: 'tenant-mk', ...user } });
}

export function insertedInto(table: unknown): Effect[] {
  return tenant.effects.filter(effect => effect.kind === 'insert' && effect.table === table);
}

export function expectNoResourceAccess() {
  expect(mocks.withTenantContext).not.toHaveBeenCalled();
  expect(mocks.directDb).not.toHaveBeenCalled();
  expect(mocks.revalidatePath).not.toHaveBeenCalled();
  expect(tenant.effects).toEqual([]);
}

export const ENTRYPOINTS = [
  ['markSlaAcknowledged', () => markSlaAcknowledged('claim-1', 'en')],
  ['sendMemberReminder', () => sendMemberReminder('claim-1', 'email', 'en')],
] as const;

export const FORBIDDEN_USERS: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
  ['member', { role: 'member' }],
  ['user', { role: 'user' }],
  ['agent', { role: 'agent' }],
  ['branch_manager on own branch', { role: 'branch_manager', branchId: 'branch-a' }],
  ['branch_manager on other branch', { role: 'branch_manager', branchId: 'branch-b' }],
  ['branch_manager without branch', { role: 'branch_manager', branchId: null }],
  ['assigned staff', { id: 'staff-9', role: 'staff' }],
  ['global_support', { role: 'global_support' }],
  ['support', { role: 'support' }],
  ['auditor', { role: 'auditor' }],
  ['promoter', { role: 'promoter' }],
  ['null role', { role: null }],
  ['unknown role', { role: 'owner' }],
  ['case-variant admin', { role: 'ADMIN' }],
  ['staff holding persisted admin grants', { role: 'staff', roles: ['admin', 'tenant_admin'] }],
];

/** The tenant context handed to withTenantContext: every ops entrypoint passes the session's authority. */
export function expectOpsTenantContext(
  _entrypoint: string,
  context: unknown,
  expected: { tenantId: string; role: string }
) {
  expect(readTenantAuthority(context as never)).toMatchObject({
    tenantId: expected.tenantId,
    accessTenantId: expected.tenantId,
    purpose: 'session',
    principal: expect.objectContaining({ role: expected.role }),
  });
}

export const ADMIN_ROLES = ['admin', 'tenant_admin', 'super_admin'] as const;

beforeEach(() => {
  vi.clearAllMocks();
  tenant = makeTenantTx();
  mocks.revalidatePath.mockImplementation(() => undefined);
  mocks.withTenantContext.mockImplementation(
    async (_context: unknown, action: (tx: unknown) => Promise<unknown>) => action(tenant.tx)
  );
});

export { mocks };
