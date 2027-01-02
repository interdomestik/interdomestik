import { authorizedSession } from '@/test/safe-action-harness';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listSaleOffers } from './sale-offers';

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), audit: vi.fn(), list: vi.fn() }));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('@interdomestik/domain-membership-billing/payment-port', () => ({
  listSaleOffers: mocks.list,
}));

const agent = { id: 'agent-1', tenantId: 'home-tenant', role: 'agent' };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.authorize.mockResolvedValue(authorizedSession(agent));
  mocks.audit.mockResolvedValue({ ok: true });
});

describe('listSaleOffers action', () => {
  it.each(['agent', 'staff', 'tenant_admin'])(
    'passes the %s home authority and session actor',
    async role => {
      const context = authorizedSession({ ...agent, role });
      mocks.authorize.mockResolvedValue(context);
      mocks.list.mockResolvedValue({ ok: true, offers: [] });
      expect(await listSaleOffers({})).toEqual({ success: true, data: [] });
      expect(mocks.list).toHaveBeenCalledExactlyOnceWith(context.authority, context.session.user);
    }
  );

  it('refuses a member before calling the port', async () => {
    mocks.authorize.mockResolvedValue(authorizedSession({ ...agent, role: 'member' }));
    expect(await listSaleOffers({})).toMatchObject({ success: false, code: 'FORBIDDEN' });
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it('refuses a guest before calling the port', async () => {
    mocks.authorize.mockResolvedValue(null);
    expect(await listSaleOffers({})).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it('rejects an injected tenant before calling the port', async () => {
    expect(await listSaleOffers({ tenantId: 'other-tenant' })).toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
    });
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it.each(['rate_unavailable', 'stale_rate'])('preserves the %s refusal', async code => {
    mocks.list.mockResolvedValue({ ok: false, code });
    expect(await listSaleOffers({})).toMatchObject({ success: false, code });
  });
});
