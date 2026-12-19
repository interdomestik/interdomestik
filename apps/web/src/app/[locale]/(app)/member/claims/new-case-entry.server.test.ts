import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  admit: vi.fn(),
  lifecycle: vi.fn(),
  neutral: vi.fn(),
}));

vi.mock('@/app/api/auth/[...all]/neutral-otp-boundary', () => ({
  evaluateNeutralOtpHost: h.neutral,
}));
vi.mock('@/lib/privacy/require-member-acceptance', () => ({ requireAdmittedMember: h.admit }));
vi.mock('@/lib/tenant/tenant-hosts', () => ({ resolveDefaultPublicTenantId: () => 'tenant_ks' }));
vi.mock('@interdomestik/domain-member', () => ({
  getMemberPortalMembership: async (params: unknown) => {
    const result = await h.lifecycle(params);
    if (typeof result === 'object') return result;
    return result
      ? { bucket: 'active', currentPeriodEnd: null, grantsNewCaseAccess: true }
      : { bucket: 'none', currentPeriodEnd: null, grantsNewCaseAccess: false };
  },
}));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));

import { resolveMemberNewCaseEntry } from './new-case-entry.server';

type User = { id: string; role: string; tenantId?: string; accessTenantId?: string };
const MEMBER: User = { id: 'member-1', role: 'member', tenantId: 'tenant_ks' };
const authority = { tenant: 'authority' };
function entryFor(user: User) {
  h.admit.mockResolvedValueOnce({ ok: true, authorized: { session: { user }, authority } });
  return resolveMemberNewCaseEntry();
}

describe('resolveMemberNewCaseEntry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.lifecycle.mockResolvedValue(false);
    h.neutral.mockReturnValue(true);
  });

  it('opens the case intake for a member with access', async () => {
    h.lifecycle.mockResolvedValue(true);
    await expect(entryFor(MEMBER)).resolves.toEqual({
      href: '/member/claims/new',
      kind: 'case',
    });
  });

  it.each(['member', 'user'])('opens the draft-only intake for an eligible %s', async role => {
    await expect(entryFor({ ...MEMBER, role })).resolves.toEqual({
      href: '/member/claims/new?mode=drafts',
      kind: 'draft',
    });
  });

  it.each([
    ['a tenant host', { neutral: false, user: MEMBER }],
    ['another tenant', { neutral: true, user: { ...MEMBER, tenantId: 'tenant_mk' } }],
    ['an agent session', { neutral: true, user: { ...MEMBER, role: 'agent' } }],
  ])('sends the member to the membership on %s', async (_label, { neutral, user }) => {
    h.neutral.mockReturnValue(neutral);
    await expect(entryFor(user)).resolves.toEqual({
      href: '/member/membership',
      kind: 'membership',
    });
  });

  it('uses the access tenant like the intake does', async () => {
    const draft = { href: '/member/claims/new?mode=drafts', kind: 'draft' };
    await expect(
      entryFor({ ...MEMBER, tenantId: 'tenant_mk', accessTenantId: ' tenant_ks ' })
    ).resolves.toEqual(draft);
    await expect(entryFor({ ...MEMBER, accessTenantId: 'tenant_mk' })).resolves.toMatchObject({
      kind: 'membership',
    });
  });

  it('never reads membership without the session authority', async () => {
    h.admit.mockResolvedValue({ ok: false, failure: { code: 'acceptance_required' } });
    h.neutral.mockReturnValue(false);
    await expect(resolveMemberNewCaseEntry()).resolves.toMatchObject({ kind: 'membership' });
    expect(h.lifecycle).not.toHaveBeenCalled();
  });

  it('keeps the draft door for an eligible member when the access check fails', async () => {
    h.lifecycle.mockRejectedValue(new Error('db down'));
    await expect(entryFor(MEMBER)).resolves.toEqual({
      href: '/member/claims/new?mode=drafts',
      kind: 'draft',
    });
  });

  it('falls back to the gated intake when the access check fails for anyone else', async () => {
    h.lifecycle.mockRejectedValue(new Error('db down'));
    h.neutral.mockReturnValue(false);
    await expect(entryFor(MEMBER)).resolves.toEqual({
      href: '/member/claims/new',
      kind: 'case',
    });
  });

  it.each([
    ['canceled', { bucket: 'canceled' }],
    ['grace expired', { bucket: 'grace_expired' }],
    ['coverage ended', { bucket: 'active', coverageEnded: true }],
  ])('sends a %s draft-door member to the membership', async (_label, lifecycle) => {
    h.lifecycle.mockResolvedValue({
      ...lifecycle,
      currentPeriodEnd: null,
      grantsNewCaseAccess: false,
    });
    await expect(entryFor(MEMBER)).resolves.toEqual({
      href: '/member/membership',
      kind: 'membership',
    });
  });

  it('reads the lifecycle with the session authority only', async () => {
    await entryFor(MEMBER);
    expect(h.lifecycle).toHaveBeenCalledWith({ authority, memberId: 'member-1' });
  });

  it('treats an unreadable host as not draft-eligible', async () => {
    h.neutral.mockImplementation(() => {
      throw new Error('bad host');
    });
    await expect(entryFor(MEMBER)).resolves.toMatchObject({ kind: 'membership' });
  });
});
