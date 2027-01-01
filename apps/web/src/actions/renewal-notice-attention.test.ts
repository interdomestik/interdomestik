import { readRenewalNoticePanel } from '@/features/admin/failed-deliveries/components/renewal-notice-attention-result';
import { authorizedSession } from '@/test/safe-action-harness';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { beforeEach, expect, it, vi } from 'vitest';
import { readRenewalNoticeAttention } from './renewal-notice-attention';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  list: vi.fn(),
  audit: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('@interdomestik/domain-membership-billing/renewal-notices', () => ({
  listNamedRenewalNotices: mocks.list,
}));

const admin = { id: 'admin-a', role: 'tenant_admin', tenantId: 'tenant-a' };
const held = {
  person: 'Synthetic member',
  company: null,
  memberUserId: 'member/a',
  kind: 'needs_reconciliation',
  periodEnd: '2027-01-29',
  attempts: 2,
  id: 'private-notice-id',
  lastErrorCode: 'private-code',
  email: 'private@example.test',
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getSession.mockResolvedValue(authorizedSession(admin).session);
  mocks.audit.mockResolvedValue({ ok: true });
  mocks.list.mockResolvedValue([held]);
});

it.each(['staff', 'agent', 'member', 'branch_manager', 'admin', 'super_admin'])(
  'does not read for %s',
  async role => {
    const user = { ...admin, role, branchId: 'branch-a', agentId: 'agent-a' };
    mocks.getSession.mockResolvedValue(authorizedSession(user).session);
    await expect(readRenewalNoticeAttention({})).resolves.toMatchObject({
      success: false,
      code: 'FORBIDDEN',
    });
    expect(mocks.list).not.toHaveBeenCalled();
  }
);

it('does not read when the session has a different access tenant', async () => {
  const { session } = authorizedSession(admin);
  mocks.getSession.mockResolvedValue({
    ...session,
    user: { ...session.user, accessTenantId: 'tenant-b' },
  });
  await expect(readRenewalNoticeAttention({})).resolves.toMatchObject({
    success: false,
    code: 'FORBIDDEN',
  });
  expect(mocks.list).not.toHaveBeenCalled();
});

it.each(['tenantId', 'accessTenantId', 'userId', 'memberUserId', 'id', 'limit'])(
  'refuses a browser-supplied %s',
  async field => {
    await expect(readRenewalNoticeAttention({ [field]: 'injected' })).resolves.toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
    });
    expect(mocks.list).not.toHaveBeenCalled();
  }
);

it('uses session authority and returns only display fields and a safe profile link', async () => {
  await expect(readRenewalNoticeAttention({})).resolves.toStrictEqual({
    success: true,
    data: {
      rows: [
        {
          kind: 'held',
          name: held.person,
          company: null,
          periodEnd: held.periodEnd,
          attempts: 2,
          profileHref: '/admin/users/member%2Fa',
        },
      ],
      hasMore: false,
    },
  });
  expect(mocks.list).toHaveBeenCalledTimes(1);
  const [[authority, limit]] = mocks.list.mock.calls;
  expect(limit).toBe(51);
  expect(readTenantAuthority(authority)).toMatchObject({
    purpose: 'session',
    tenantId: admin.tenantId,
    accessTenantId: admin.tenantId,
    principal: { role: admin.role, userId: admin.id },
  });
});

it('omits the link for an unaddressable member ID and for a removed roster name', async () => {
  mocks.list.mockResolvedValue([
    { ...held, memberUserId: '..' },
    { ...held, person: null, company: 'Synthetic company' },
  ]);
  const result = await readRenewalNoticeAttention({});
  expect(result.success && result.data?.rows.map(row => row.profileHref)).toStrictEqual([
    undefined,
    null,
  ]);
});

it.each([50, 51])('shows overflow only when there are more than 50 rows (%i)', async count => {
  mocks.list.mockResolvedValue(Array.from({ length: count }, () => held));
  const result = await readRenewalNoticeAttention({});
  expect(result).toMatchObject({ success: true, data: { hasMore: count === 51 } });
  expect(result.success && result.data?.rows).toHaveLength(50);
});

it('returns a panel error without database details on a failed read', async () => {
  mocks.list.mockRejectedValue(new Error('private database details'));
  await expect(readRenewalNoticePanel(readRenewalNoticeAttention)).resolves.toBe('error');
});
