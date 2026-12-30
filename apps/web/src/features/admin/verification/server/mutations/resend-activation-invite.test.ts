import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  reads: [] as unknown[][],
  predicates: [] as SQL[],
  lockModes: [] as string[],
  audits: [] as Array<Record<string, unknown>>,
  sendMemberActivationInvite: vi.fn(),
  enterTransaction: vi.fn(),
  readOutcome: vi.fn(),
  reserveOutcome: vi.fn(),
}));

vi.mock('@/lib/member-activation-invite', () => ({
  sendMemberActivationInvite: hoisted.sendMemberActivationInvite,
}));
vi.mock('@interdomestik/domain-communications/notification-deliveries', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@interdomestik/domain-communications/notification-deliveries')
  >()),
  readDeliveryOutcome: hoisted.readOutcome,
  reserveDeliveryOutcome: hoisted.reserveOutcome,
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: async (_authority: unknown, callback: (tx: unknown) => unknown) => {
    hoisted.enterTransaction();
    return callback(createTx());
  },
}));

import type { ProtectedActionContext } from '@/lib/safe-action';
import { canResendActivationInvite } from '../queries/read-access';
import { resendActivationInviteCore } from './resend-activation-invite';

// Each read ends in `for` (a row lock) or `limit`; both answer the next queued rows.
function createTx() {
  const next = async () => hoisted.reads.shift() ?? [];
  const chain: Record<string, unknown> = {
    for: (mode: string) => {
      hoisted.lockModes.push(mode);
      return next();
    },
    limit: next,
  };
  for (const step of ['from', 'leftJoin']) chain[step] = () => chain;
  chain.where = (predicate: SQL) => {
    hoisted.predicates.push(predicate);
    return chain;
  };
  return {
    select: () => chain,
    insert: () => ({
      values: async (row: Record<string, unknown>) => void hoisted.audits.push(row),
    }),
  };
}

function ctxFor(role: string, branchId: string | null = null) {
  return {
    tenantId: 'tenant-1',
    userRole: role,
    session: { user: { id: 'actor-1', role, branchId } },
    authority: mintTestTenantAuthority('tenant-1'),
    scope: { branchId, actorAgentId: null, attributedAgentId: null },
  } as unknown as ProtectedActionContext;
}

const succeeded = { leadId: 'lead-1', status: 'succeeded' };
const converted = { branchId: 'branch-1', convertedUserId: 'member-1' };
const unverified = {
  memberId: 'member-1',
  email: 'member@example.test',
  emailVerified: false,
};
const input = { attemptId: 'att-1' };
const notFound = { success: false, error: 'not_found' };

function queue(...reads: unknown[][]) {
  hoisted.reads.splice(0, hoisted.reads.length, ...reads);
}

describe('resendActivationInviteCore (ACQ-2b2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.audits.length = 0;
    hoisted.predicates.length = 0;
    hoisted.lockModes.length = 0;
    hoisted.sendMemberActivationInvite.mockResolvedValue({ sent: true });
    hoisted.readOutcome.mockResolvedValue(undefined);
    hoisted.reserveOutcome.mockImplementation((_tx, identity) =>
      Promise.resolve({ inserted: true, reservation: identity })
    );
  });

  it('resends to the committed member email and audits without the email', async () => {
    queue([succeeded], [converted], [unverified], []);

    await expect(resendActivationInviteCore(ctxFor('tenant_admin'), input)).resolves.toEqual({
      success: true,
      invite: 'sent',
    });
    expect(hoisted.lockModes).toEqual(['update', 'update']);
    expect(hoisted.sendMemberActivationInvite).toHaveBeenCalledWith({
      email: 'member@example.test',
      tenantId: 'tenant-1',
      delivery: expect.objectContaining({ subject: 'member-1', id: expect.any(String) }),
    });
    expect(hoisted.audits).toEqual([
      expect.objectContaining({
        tenantId: 'tenant-1',
        actorId: 'actor-1',
        action: 'MEMBER_ACTIVATION_INVITE_RESENT',
        entityType: 'payment_attempt',
        entityId: 'att-1',
      }),
    ]);
    expect(JSON.stringify(hoisted.audits)).not.toContain('example.test');
  });

  it('lets a branch manager resend only inside their branch', async () => {
    queue([succeeded], [converted], [unverified], []);
    await expect(
      resendActivationInviteCore(ctxFor('branch_manager', 'branch-1'), input)
    ).resolves.toMatchObject({ success: true });

    queue([succeeded], [converted], [unverified], []);
    await expect(
      resendActivationInviteCore(ctxFor('branch_manager', 'branch-2'), input)
    ).resolves.toEqual(notFound);
    expect(hoisted.sendMemberActivationInvite).toHaveBeenCalledTimes(1);
    expect(hoisted.audits).toHaveLength(1);
  });

  it.each([
    ['super_admin', true],
    ['admin', true],
    ['tenant_admin', true],
    ['branch_manager', true],
    ['staff', false],
    ['agent', false],
    ['member', false],
  ])('admits %s to resend: %s', (role, admitted) => {
    expect(canResendActivationInvite(role)).toBe(admitted);
  });

  it('refuses staff before any read', async () => {
    queue([{ id: 'att-1' }], [unverified], []);
    await expect(resendActivationInviteCore(ctxFor('staff', 'branch-1'), input)).resolves.toEqual(
      notFound
    );
    expect(hoisted.reads).toHaveLength(3);
    expect(hoisted.sendMemberActivationInvite).not.toHaveBeenCalled();
  });

  it.each(['agent', 'member'])('refuses a %s without reading, auditing or sending', async role => {
    queue([{ id: 'att-1' }], [unverified], []);

    await expect(resendActivationInviteCore(ctxFor(role, 'branch-1'), input)).resolves.toEqual(
      notFound
    );
    expect(hoisted.reads).toHaveLength(3);
    expect(hoisted.predicates).toEqual([]);
    expect(hoisted.audits).toEqual([]);
    expect(hoisted.sendMemberActivationInvite).not.toHaveBeenCalled();
  });

  it('refuses a branch manager without an assigned branch before reading or sending', async () => {
    queue([{ id: 'att-1' }], [unverified], []);

    await expect(resendActivationInviteCore(ctxFor('branch_manager'), input)).resolves.toEqual(
      notFound
    );
    expect(hoisted.enterTransaction).not.toHaveBeenCalled();
    expect(hoisted.predicates).toEqual([]);
    expect(hoisted.reads).toHaveLength(3);
    expect(hoisted.audits).toEqual([]);
    expect(hoisted.sendMemberActivationInvite).not.toHaveBeenCalled();
  });

  it.each(['attempt', 'lead'])(
    'binds the lock to the session tenant and refuses a foreign %s',
    async target => {
      const foreignId = `foreign-${target}`;
      const foreignAttempt = target === 'attempt';
      const request = foreignAttempt ? { attemptId: foreignId } : input;
      if (foreignAttempt) queue([]);
      else queue([{ ...succeeded, leadId: foreignId }], []);
      await expect(resendActivationInviteCore(ctxFor('tenant_admin'), request)).resolves.toEqual(
        notFound
      );
      expect(hoisted.predicates).toHaveLength(foreignAttempt ? 1 : 2);
      const { sql, params } = new PgDialect().sqlToQuery(
        hoisted.predicates[foreignAttempt ? 0 : 1]
      );
      expect(sql).toBe(
        foreignAttempt
          ? '("lead_payment_attempts"."id" = $1 and "lead_payment_attempts"."tenant_id" = $2)'
          : '("member_leads"."id" = $1 and "member_leads"."tenant_id" = $2 and "member_leads"."status" = $3)'
      );
      expect(params).toEqual(
        foreignAttempt ? [foreignId, 'tenant-1'] : [foreignId, 'tenant-1', 'converted']
      );
      expect(hoisted.lockModes).toEqual(foreignAttempt ? ['update'] : ['update', 'update']);
      expect(hoisted.reserveOutcome).not.toHaveBeenCalled();
      expect(hoisted.audits).toEqual([]);
      expect(hoisted.sendMemberActivationInvite).not.toHaveBeenCalled();
    }
  );

  it('answers not found for an unknown or unconverted attempt', async () => {
    queue([]);
    await expect(resendActivationInviteCore(ctxFor('admin'), input)).resolves.toEqual(notFound);
    queue([succeeded], []);
    await expect(resendActivationInviteCore(ctxFor('admin'), input)).resolves.toEqual(notFound);
    expect(hoisted.sendMemberActivationInvite).not.toHaveBeenCalled();
  });

  it('never re-invites a member who already proved their mailbox', async () => {
    queue([succeeded], [converted], [{ ...unverified, emailVerified: true }]);
    await expect(resendActivationInviteCore(ctxFor('admin'), input)).resolves.toEqual({
      success: false,
      error: 'already_active',
    });
    expect(hoisted.audits).toHaveLength(0);
  });

  it('rate-limits a resend inside the cooldown window', async () => {
    queue([succeeded], [converted], [unverified], [{ id: 'audit-recent' }]);
    await expect(resendActivationInviteCore(ctxFor('admin'), input)).resolves.toEqual({
      success: false,
      error: 'cooldown',
    });
    expect(hoisted.audits).toHaveLength(0);
    expect(hoisted.sendMemberActivationInvite).not.toHaveBeenCalled();
  });

  it.each(['reserved', 'dispatching', 'unconfirmed', undefined])(
    'holds the conversion or an audited resend after cooldown (conversion state %s)',
    async state => {
      const prior = state ? [] : [{ id: 'previous-admission' }];
      queue([succeeded], [converted], [unverified], [], prior);
      if (state)
        hoisted.readOutcome.mockResolvedValue({ state, kind: 'activation', channel: 'email' });
      await expect(resendActivationInviteCore(ctxFor('tenant_admin'), input)).resolves.toEqual({
        success: false,
        error: 'delivery_failed',
      });
      expect(hoisted.readOutcome).toHaveBeenCalledOnce();
      expect(hoisted.reserveOutcome).not.toHaveBeenCalled();
      expect(hoisted.audits).toHaveLength(0);
      expect(hoisted.sendMemberActivationInvite).not.toHaveBeenCalled();
    }
  );

  it('reports a delivery failure and logs no email', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    hoisted.sendMemberActivationInvite.mockResolvedValue({
      sent: false,
      reason: 'delivery_failed',
    });
    queue([succeeded], [converted], [unverified], []);

    await expect(resendActivationInviteCore(ctxFor('admin'), input)).resolves.toEqual({
      success: false,
      error: 'delivery_failed',
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain('example.test');
    log.mockRestore();
  });
  it('skips synthetic invites before resend audit or provider request', async () => {
    queue([succeeded], [converted], [{ ...unverified, email: 'member@example.invalid' }]);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(await resendActivationInviteCore(ctxFor('admin'), input)).toEqual({
        success: true,
        invite: 'skipped',
      });
      expect(hoisted.audits).toHaveLength(0);
      expect(hoisted.sendMemberActivationInvite).not.toHaveBeenCalled();
      expect(log).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });
});
