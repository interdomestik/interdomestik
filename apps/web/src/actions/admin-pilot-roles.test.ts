import { authorizedSession, MEMBER_A } from '@/test/safe-action-harness';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  audit: vi.fn(),
  write: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@sentry/nextjs', () => ({ setTag: vi.fn(), setUser: vi.fn(), captureException: vi.fn() }));
vi.mock('@interdomestik/domain-users/admin/pilot-roles', () => ({ writePilotRole: mocks.write }));
vi.mock('./admin-rbac-authority', () => ({ revalidateAdminUserPage: mocks.revalidate }));

import { mutatePilotRole } from './admin-pilot-roles';

const input = {
  operationKey: 'a97a4eb3-7194-4a41-8b41-caeddc07166d',
  targetId: 'test-target',
  operation: 'grant',
  role: 'staff',
  branchId: 'test-branch',
};
const actor = authorizedSession({ ...MEMBER_A, id: 'test-admin', role: 'tenant_admin' });
const context = { ...actor, session: { ...actor.session, session: { id: 'test-session' } } };

describe('pilot role action', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.authorize.mockResolvedValue(context);
    mocks.audit.mockResolvedValue({ ok: true });
  });

  it.each(['tenantId', 'actorId', 'roleOwner', 'sessionId'])('refuses injected %s', async field => {
    await expect(mutatePilotRole({ ...input, [field]: 'test-injected' })).resolves.toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
    });
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it('refuses an ordinary member', async () => {
    mocks.authorize.mockResolvedValue(authorizedSession(MEMBER_A));
    await expect(mutatePilotRole(input)).resolves.toMatchObject({
      success: false,
      code: 'FORBIDDEN',
    });
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it('uses the authenticated actor and live-session identifier', async () => {
    mocks.write.mockResolvedValue('applied');
    await expect(mutatePilotRole(input)).resolves.toEqual({
      success: true,
      data: { outcome: 'applied' },
    });
    expect(mocks.write).toHaveBeenCalledExactlyOnceWith(
      context.authority,
      { id: 'test-admin', sessionId: 'test-session' },
      input
    );
    expect(mocks.revalidate).toHaveBeenCalledOnce();
  });

  it.each(['closed', 'conflict', 'inconclusive'])(
    'surfaces %s as an unsuccessful action',
    async outcome => {
      mocks.write.mockResolvedValue(outcome);
      await expect(mutatePilotRole(input)).resolves.toMatchObject({
        success: false,
        code: `PILOT_ROLE_${outcome.toUpperCase()}`,
      });
      expect(mocks.revalidate).not.toHaveBeenCalled();
    }
  );
});
