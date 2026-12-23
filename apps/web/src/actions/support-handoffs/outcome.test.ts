// @vitest-environment node
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { ROLES } from '@interdomestik/shared-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createHandoffStore, createHandoffTransaction, type Write } from './outcome.test-support';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  granted: [] as unknown[],
  revalidatePath: vi.fn(),
  transaction: vi.fn(),
}));

// The session producer, the action wrapper, the app core, the domain command and the audit writer
// are real. Only the stored session, the request and the transaction are replaced.
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('@/lib/tenant-authority.server', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/tenant-authority.server')>();
  return {
    ...actual,
    // The real producer; the authority it grants is remembered by identity.
    authorizeSessionTenant: async (requestHeaders?: Headers) => {
      const authorized = await actual.authorizeSessionTenant(requestHeaders);
      if (authorized) mocks.granted.push(authorized.authority);
      return authorized;
    },
  };
});
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.transaction,
}));
vi.mock('@/lib/notifications', () => ({
  clearSupportHandoffPublicResponseNotifications: vi.fn().mockResolvedValue({ success: true }),
}));

import { acceptSupportHandoff, closeSupportHandoff, reassignSupportHandoff } from './lifecycle';
import * as response from './response';

type Fields = Record<string, string | null>;

const STAFF = { id: 'staff-1', role: 'staff', tenantId: 'tenant-1', branchId: 'branch-1' };
const REASSIGN: Fields = { expectedVersion: '2', nextStaffId: 'staff-2', reason: 'On leave' };
const ACTIONS = {
  accept: [acceptSupportHandoff, { expectedVersion: '2' }, 'accepted'],
  reassign: [reassignSupportHandoff, REASSIGN, 'reassigned'],
  close: [closeSupportHandoff, { expectedVersion: '2', reason: 'Resolved' }, 'closed'],
  response: [
    response.sendSupportHandoffPublicResponse,
    { expectedVersion: '0', publicResponse: 'An answer' },
    'public_response_updated',
  ],
} as const;

it('leaves no action under the name that older tabs call and read as a success', () => {
  expect(Object.keys(response)).toEqual(['sendSupportHandoffPublicResponse']);
});

describe.each(['accept', 'reassign', 'close', 'response'] as const)('support handoff %s', name => {
  const [action, ownFields, event] = ACTIONS[name];
  let store: ReturnType<typeof createHandoffStore>;
  let writes: Write[];

  const signIn = (user: Record<string, unknown> | null) =>
    mocks.getSession.mockResolvedValue(user && { session: {}, user });

  function run(fields: Fields = {}) {
    const data = new FormData();
    for (const [key, value] of Object.entries({ handoffId: 'handoff-1', ...ownFields, ...fields }))
      if (value !== null) data.set(key, value);
    return action(null, data);
  }

  const audits = () => writes.filter(write => write.sql.includes('"audit_log"'));
  const changes = () => writes.filter(write => !write.sql.includes('"audit_log"'));

  /** Every transaction of a call, the audit included, ran under the caller's own authority. */
  function expectCallerAuthority(user: Record<string, unknown>) {
    expect(mocks.transaction).toHaveBeenCalled();
    expect(mocks.granted).toHaveLength(1);
    for (const [authority] of mocks.transaction.mock.calls)
      expect(authority).toBe(mocks.granted[0]);
    expect(readTenantAuthority(mocks.transaction.mock.calls[0][0])).toMatchObject({
      tenantId: user.tenantId,
      accessTenantId: user.tenantId,
      purpose: 'session',
      principal: { userId: user.id, role: user.role, branchId: user.branchId },
    });
  }

  async function expectRefusal(code: string, fields?: Fields) {
    const result = await run(fields);
    expect(result).toMatchObject({ success: false, code });
    // The browser learns the code, its fixed text and the names of its own invalid fields.
    expect(['success', 'code', 'error', 'issues']).toEqual(
      expect.arrayContaining(Object.keys(result))
    );
    expect(JSON.stringify(result)).not.toMatch(/tenant-|member-|branch-|staff-|handoff-/);
    expect(changes()).toEqual([]);
    expect(JSON.stringify(audits())).not.toContain(`support_handoff.${event}`);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.granted.length = 0;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    store = createHandoffStore();
    if (name !== 'accept')
      Object.assign(store.support_handoffs[0], { status: 'accepted', staff_id: 'staff-1' });
    writes = [];
    mocks.transaction.mockImplementation((_authority, work) =>
      work(createHandoffTransaction(store, writes))
    );
    signIn(STAFF);
  });

  it.each([
    ['the session', 'branch-1'],
    ['the stored staff record', null],
  ])('lets staff act in the branch of %s, once and audited', async (_source, branchId) => {
    signIn({ ...STAFF, branchId });
    await expect(run()).resolves.toEqual({ success: true });
    expectCallerAuthority({ ...STAFF, branchId });
    expect(changes().filter(write => write.sql.includes('update "support_handoffs"'))).toHaveLength(
      1
    );
    expect(audits()).toHaveLength(1);
    expect(audits()[0].params).toEqual(
      expect.arrayContaining(['tenant-1', 'staff-1', 'staff', `support_handoff.${event}`])
    );
    expect(mocks.revalidatePath).toHaveBeenCalled();
  });

  it.each([...Object.values(ROLES).filter(role => role !== 'staff'), 'user', null])(
    'refuses the role %s and records only the refusal',
    async role => {
      signIn({ ...STAFF, role });
      await expectRefusal('FORBIDDEN');
      expectCallerAuthority({ ...STAFF, role });
      expect(audits().map(write => write.params)).toEqual([
        expect.arrayContaining(['tenant-1', 'staff-1', 'action.refused']),
      ]);
    }
  );

  it('refuses a caller without a session, without a tenant or without a branch', async () => {
    signIn(null);
    await expectRefusal('UNAUTHORIZED');
    signIn({ ...STAFF, tenantId: null });
    await expectRefusal('MISSING_TENANT');
    signIn({ ...STAFF, id: 'unknown', branchId: null });
    await expectRefusal('FORBIDDEN');
  });

  // The colleague of a reassignment is looked up first, in the caller's own tenant and branch.
  const outside = name === 'reassign' ? 'target_denied' : 'CONFLICT';
  it.each([
    ['tenant', { tenantId: 'tenant-2' }],
    ['branch', { branchId: 'branch-2' }],
  ])('refuses staff of another %s', async (_scope, user) => {
    signIn({ ...STAFF, ...user });
    await expectRefusal(outside);
    expectCallerAuthority({ ...STAFF, ...user });
  });

  it('takes no tenant from the form', async () => {
    signIn({ ...STAFF, tenantId: 'tenant-2' });
    await expectRefusal('VALIDATION_ERROR', { tenantId: 'tenant-1' });
  });

  it('refuses a stale, a missing and an unreadable version', async () => {
    store.support_handoffs[0].lifecycle_version = 3;
    store.support_handoffs[0].public_response_version = 1;
    await expectRefusal('CONFLICT');
    await expectRefusal('VALIDATION_ERROR', { expectedVersion: null });
    await expectRefusal('VALIDATION_ERROR', { expectedVersion: 'latest' });
  });

  it.each(['', ' ', '\t\n', '0x0', '-0', '0.0', '0e1'])(
    'refuses the version %j on a handoff that nobody has touched',
    async expectedVersion => {
      store.support_handoffs[0].lifecycle_version = 0;
      await expectRefusal('VALIDATION_ERROR', { expectedVersion });
      await expect(run({ expectedVersion: '0' })).resolves.toEqual({ success: true });
    }
  );

  if (name !== 'accept') {
    it('refuses staff who do not own the handoff', async () => {
      signIn({ ...STAFF, id: 'staff-2' });
      await expectRefusal('CONFLICT');
    });

    it('refuses an empty text', async () => {
      await expectRefusal('VALIDATION_ERROR', {
        [name === 'response' ? 'publicResponse' : 'reason']: '  ',
      });
    });
  }

  if (name === 'reassign') {
    it.each(['moved', 'foreign', 'manager-1', 'unknown'])(
      'refuses %s, who is not staff of this branch',
      nextStaffId => expectRefusal('target_denied', { nextStaffId })
    );
  }
});
