import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { describe, expect, it, vi } from 'vitest';

import { evaluateClosedOfficeMail } from './closed-office-mail-contract';

type Attempt = Parameters<typeof evaluateClosedOfficeMail>[0];
type Recipient = NonNullable<Attempt['recipient']>;

const mailbox = 'office-recipient@example.invalid';
const recipient: Recipient = {
  userId: 'office-recipient',
  tenantId: 'tenant_mk',
  role: 'staff',
  accountStatus: 'active',
  tenantActive: true,
  branchStatus: 'active',
  email: mailbox,
  emailVerified: true,
  emailSuppressed: false,
};

function fixture(changes: Partial<Attempt> = {}): Attempt {
  return {
    mode: 'office',
    authority: mintTestTenantAuthority('tenant_mk', { purpose: 'session', userId: 'sender' }),
    eventTenantId: 'tenant_mk',
    producer: 'office',
    operationId: 'synthetic-operation-1',
    recipientUserId: recipient.userId,
    eventAllowsRecipient: true,
    recipient,
    ...changes,
  };
}

function simulate(changes: Partial<Attempt> = {}) {
  const dispatch = vi.fn();
  const record = vi.fn();
  const decision = evaluateClosedOfficeMail(fixture(changes));
  if (decision.outcome === 'eligible') dispatch(decision.mailbox);
  if (decision.outcome === 'skipped') record(decision.receipt);
  return { decision, dispatch, record };
}

describe('dormant closed-office email admission', () => {
  it.each(['staff', 'branch_manager', 'tenant_admin', 'admin'])(
    'admits only the resolved canonical mailbox for same-tenant active %s',
    role => {
      const { decision, dispatch, record } = simulate({ recipient: { ...recipient, role } });
      expect(decision).toEqual({ outcome: 'eligible', mailbox });
      expect(dispatch).toHaveBeenCalledExactlyOnceWith(mailbox);
      expect(record).not.toHaveBeenCalled();
    }
  );

  it.each([
    'member',
    'agent',
    'partner',
    'expert',
    'auditor',
    'global_support',
    'super_admin',
    'legal',
    'unknown',
    null,
  ])('skips a resolved recipient with role %s', role => {
    const { dispatch, record } = simulate({ recipient: { ...recipient, role } });
    expect(record).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        state: 'skipped',
        scope: 'tenant',
        reason: 'recipient_out_of_scope',
      })
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it.each([
    ['other tenant', { tenantId: 'tenant_ks' }],
    ['different user', { userId: 'another-user' }],
    ['inactive account', { accountStatus: 'inactive' }],
    ['unknown account status', { accountStatus: 'unknown' }],
    ['inactive tenant', { tenantActive: false }],
    ['inactive branch', { branchStatus: 'inactive' }],
    ['unknown branch status', { branchStatus: 'unknown' }],
  ] as const)('skips %s', (_label, fields) => {
    const { dispatch, record } = simulate({ recipient: { ...recipient, ...fields } });
    expect(record).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        state: 'skipped',
        reason: 'recipient_out_of_scope',
      })
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it.each(['branch_manager', 'admin'])(
    'skips %s for a WP-11 staff event even with an otherwise eligible claim scope',
    role => {
      const { dispatch, record } = simulate({
        producer: 'claim',
        eventAllowsRecipient: true,
        recipient: { ...recipient, role },
      });
      expect(record).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          reason: 'recipient_out_of_scope',
        })
      );
      expect(dispatch).not.toHaveBeenCalled();
    }
  );

  it.each(['staff', 'tenant_admin'])('requires independent case scope for %s', role => {
    const changes = { producer: 'claim' as const, recipient: { ...recipient, role } };
    const denied = simulate({ ...changes, eventAllowsRecipient: false });
    expect(denied.record).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        reason: 'recipient_out_of_scope',
      })
    );
    expect(denied.dispatch).not.toHaveBeenCalled();
    expect(simulate(changes).dispatch).toHaveBeenCalledExactlyOnceWith(mailbox);
  });

  it.each([
    { to: [mailbox, 'outside@example.invalid'] },
    { to: 'alias@example.invalid' },
    { cc: mailbox },
    { bcc: 'outside@example.invalid' },
    { envelope: { to: mailbox, bcc: 'outside@example.invalid' } },
  ])('refuses any supplied envelope even with an eligible verified mailbox', envelope => {
    const { dispatch, record } = simulate({ mode: 'office', ...envelope });
    expect(record).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        state: 'skipped',
        reason: 'email_suppressed',
      })
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('skips unknown or address-only recipients and records no proposed identity', () => {
    for (const changes of [
      { recipient: null },
      { recipientUserId: null },
      { recipientUserId: 'external@example.invalid' },
    ]) {
      const { decision, dispatch } = simulate(changes);
      expect(decision).toMatchObject({ outcome: 'skipped', receipt: { scope: 'tenant' } });
      expect(JSON.stringify(decision)).not.toContain('@');
      expect(JSON.stringify(decision)).not.toContain('office-recipient');
      expect(dispatch).not.toHaveBeenCalled();
    }
  });

  it.each([
    { emailVerified: false },
    { emailSuppressed: true },
    { email: 'Name <office-recipient@example.invalid>' },
    { email: 'office-recipient@example.invalid, outside@example.invalid' },
    { email: 'office-recipient@ example.invalid' },
    { email: 'office-recipient@example.invalid.' },
    { email: 'office-recipient@example.invalid\n' },
  ])('skips unverified, suppressed or ambiguous mailboxes', fields => {
    const { dispatch, record } = simulate({ recipient: { ...recipient, ...fields } });
    expect(record).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        state: 'skipped',
        reason: fields.emailVerified === false ? 'email_unverified' : 'email_suppressed',
      })
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it.each([undefined, '', 'closed', 'production', 'Office', 'office '])(
    'stays closed for mode %s',
    mode => {
      const { dispatch, record } = simulate({ mode });
      expect(record).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          reason: 'email_suppressed',
        })
      );
      expect(dispatch).not.toHaveBeenCalled();
    }
  );

  it.each(['credential', 'legacy'] as const)('leaves the %s producer closed', producer => {
    const { dispatch, record } = simulate({ producer });
    expect(record).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        reason: 'email_suppressed',
      })
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it.each([
    { authority: null },
    { authority: {} as TenantAuthority },
    { authority: mintTestTenantAuthority('tenant_mk', { purpose: 'session' }) },
    {
      authority: mintTestTenantAuthority('tenant_mk', {
        purpose: 'session',
        userId: 'sender',
        accessTenantId: 'tenant_ks',
      }),
    },
    { eventTenantId: 'tenant_ks' },
  ])('records only a system refusal without valid event authority', changes => {
    const { dispatch, record } = simulate(changes);
    expect(record).toHaveBeenCalledExactlyOnceWith({
      state: 'skipped',
      scope: 'system-deny-only',
      key: '["system-deny-only","office","synthetic-operation-1","email"]',
      reason: 'authority_missing',
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('binds a retry to the same content-free key and scopes another tenant separately', () => {
    const denied = { ...recipient, role: 'member' };
    const first = simulate({ recipient: denied }).decision;
    expect(first).toEqual(simulate({ recipient: denied }).decision);
    const otherTenant = simulate({
      authority: mintTestTenantAuthority('tenant_ks', { purpose: 'session', userId: 'sender' }),
      eventTenantId: 'tenant_ks',
      recipient: { ...denied, tenantId: 'tenant_ks' },
    }).decision;
    expect(first).toEqual({
      outcome: 'skipped',
      receipt: {
        state: 'skipped',
        scope: 'tenant',
        key: '["tenant_mk","office","synthetic-operation-1","email","office-recipient"]',
        reason: 'recipient_out_of_scope',
      },
    });
    expect(otherTenant).not.toEqual(first);
    expect(JSON.stringify(first)).not.toContain(mailbox);
  });

  it('emits neither transport nor a receipt with an invalid operation identity', () => {
    const { decision, dispatch, record } = simulate({ operationId: 'outside@example.invalid' });
    expect(decision).toEqual({ outcome: 'failed', reason: 'operation_identity_invalid' });
    expect(dispatch).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });
});
