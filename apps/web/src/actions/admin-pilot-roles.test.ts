// @vitest-environment node

import { authorizedSession, MEMBER_A } from '@/test/safe-action-harness';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ids,
  seedK1,
  withK1Login,
} from '../../../../packages/database/test/k1-role-writer.fixture';
import {
  migrateJournal,
  withScratchDatabase,
} from '../../../../packages/database/test/pg/scratch-database';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  audit: vi.fn(),
  write: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@sentry/nextjs', () => ({ setTag: vi.fn(), setUser: vi.fn(), captureException: vi.fn() }));
vi.mock('@interdomestik/domain-users/admin/pilot-roles', () => ({ writePilotRole: mocks.write }));
vi.mock('./admin-rbac-authority', () => ({ revalidateAdminUserPage: mocks.revalidate }));

import { mutatePilotRole } from './admin-pilot-roles';

const input = {
  operationKey: '00000000-0000-4000-8000-000000000126',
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

  it('requires a delegation for an operator and refuses one for an entity admin', async () => {
    await expect(mutatePilotRole({ ...input, delegationId: randomUUID() })).resolves.toMatchObject({
      success: false,
      code: 'FORBIDDEN',
    });
    mocks.authorize.mockResolvedValue({
      ...context,
      session: { ...context.session, user: { ...context.session.user, role: 'super_admin' } },
    });
    await expect(mutatePilotRole(input)).resolves.toMatchObject({
      success: false,
      code: 'FORBIDDEN',
    });
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it.runIf(
    process.env.REQUIRE_RLS_INTEGRATION === '1' || process.env.REQUIRE_K1_ACTION_PROOF === '1'
  )(
    'applies a role through the action for an operator whose home tenant differs',
    async () => {
      const migrations = fileURLToPath(
        new URL('../../../../packages/database/drizzle/', import.meta.url)
      );
      await withScratchDatabase(
        'k1_action',
        async (admin, _, url) => {
          await migrateJournal(admin, migrations);
          await seedK1(admin);
          await admin`INSERT INTO pilot_role_binding VALUES (true, ${ids.pilot}, ${ids.branch})`;
          const operator = authorizedSession({
            id: ids.operator,
            role: 'super_admin',
            tenantId: ids.other,
          });
          mocks.authorize.mockResolvedValue({
            ...operator,
            session: { ...operator.session, session: { id: ids.operatorSession } },
          });
          const { writePilotRole } = await vi.importActual<
            typeof import('@interdomestik/domain-users/admin/pilot-roles')
          >('@interdomestik/domain-users/admin/pilot-roles');
          mocks.write.mockImplementation(writePilotRole);

          const delegationId = randomUUID();
          await withK1Login(admin, url, 'approval', async issuer => {
            await issuer`INSERT INTO pilot_role_delegations
            (id, tenant_id, actor_id, session_id, purpose, approval_ref, expires_at)
            VALUES (${delegationId}, ${ids.pilot}, ${ids.operator}, ${ids.operatorSession},
              'pilot_role_management', 'test', now() + interval '5 minutes')`;
          });
          await withK1Login(admin, url, 'role_call', async (_login, _role, commandUrl) => {
            vi.stubEnv('K1_ROLE_COMMAND_DATABASE_URL', commandUrl.href);
            const request = { ...input, targetId: ids.member, branchId: ids.branch, delegationId };
            try {
              await expect(
                mutatePilotRole({ ...request, delegationId: randomUUID() })
              ).resolves.toMatchObject({
                success: false,
                code: 'FORBIDDEN',
              });
              expect(await admin`SELECT id FROM "session" WHERE "userId" = ${ids.member}`).toEqual([
                { id: ids.memberSession },
              ]);
              await expect(mutatePilotRole(request)).resolves.toEqual({
                success: true,
                data: { outcome: 'applied' },
              });
              expect(
                await admin`SELECT tenant_id, role, branch_id FROM "user" WHERE id = ${ids.member}`
              ).toEqual([{ tenant_id: ids.pilot, role: 'staff', branch_id: ids.branch }]);
              expect(
                await admin`SELECT tenant_id, role, branch_id FROM user_roles
                  WHERE user_id = ${ids.member} ORDER BY role`
              ).toEqual([
                { tenant_id: ids.pilot, role: 'member', branch_id: null },
                { tenant_id: ids.pilot, role: 'staff', branch_id: ids.branch },
              ]);
              expect(await admin`SELECT id FROM "session" WHERE "userId" = ${ids.member}`).toEqual(
                []
              );
              expect(await admin`SELECT tenant_id, actor_id FROM pilot_role_receipts`).toEqual([
                { tenant_id: ids.pilot, actor_id: ids.operator },
              ]);
            } finally {
              vi.unstubAllEnvs();
            }
          });
        },
        { loopbackOnly: true }
      );
    },
    60_000
  );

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
