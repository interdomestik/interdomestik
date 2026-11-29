import { describe, expect, it, vi } from 'vitest';

// The staff-detail runner checks the disposable target and provisions the restricted login.
const enabled =
  process.env.S8_STAFF_DETAIL_DB_PROOF === '1' || process.env.REQUIRE_RLS_INTEGRATION === '1';

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), captureException: vi.fn() }));

vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
// This runner calls the production action without a Next request. Keep only the
// presentation translation request out of the database and authorization proof.
vi.mock('next-intl/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next-intl/server')>()),
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@sentry/nextjs', () => ({
  captureException: mocks.captureException,
  setUser: vi.fn(),
  setTag: vi.fn(),
}));

async function useDisposableRefusalTarget() {
  const adminUrl = new URL(process.env.E2E_DATABASE_URL!);
  const runtimeUrl = new URL(process.env.DATABASE_URL_RLS!);
  expect(adminUrl.hostname).toBe('127.0.0.1');
  expect(runtimeUrl.host).toBe(adminUrl.host);
  expect(runtimeUrl.pathname).toBe(adminUrl.pathname);
  expect(runtimeUrl.username).not.toBe(adminUrl.username);
  // Both URLs are checked before the database modules see the web test configuration.
  const { assertDisposableUrl } =
    await import('../../../../packages/database/src/disposable-client');
  assertDisposableUrl(adminUrl.href);
  assertDisposableUrl(runtimeUrl.href);
  vi.stubEnv('DATABASE_URL', adminUrl.href);
  return runtimeUrl;
}

describe.skipIf(!enabled)('refusal audit with a restricted database role', () => {
  it('records one production action refusal in the session access tenant', async () => {
    const runtimeUrl = await useDisposableRefusalTarget();
    const { and, auditLog, dbAdmin, eq, inArray, sql, tenants, user } =
      await import('@interdomestik/database');
    const { withTenantAuthority } =
      await import('@interdomestik/database/tenant-authority-context');
    const { mintTestTenantAuthority } =
      await import('@interdomestik/database/testing/tenant-authority');
    const { getMemberNotes } = await import('@/actions/member-notes');

    const token = process.env.S8_STAFF_DETAIL_RUN_TOKEN!;
    expect(token).toMatch(/^[a-f0-9]{16}$/);
    const accessTenantId = `refusal-audit-${token}-access`;
    const homeTenantId = `refusal-audit-${token}-home`;
    const actorId = `refusal-audit-${token}-actor`;
    const operation = 'memberNotes.list';
    const actor = {
      id: actorId,
      tenantId: homeTenantId,
      name: 'Refusal audit fixture',
      email: `${actorId}@example.test`,
      role: 'member',
    };
    const accessAuthority = mintTestTenantAuthority(accessTenantId);
    const homeAuthority = mintTestTenantAuthority(homeTenantId);
    const byRefusal = and(
      eq(auditLog.actorId, actorId),
      eq(auditLog.action, 'action.refused'),
      eq(auditLog.entityId, operation)
    );

    try {
      await dbAdmin.insert(tenants).values([
        {
          id: accessTenantId,
          name: 'Access fixture',
          legalName: 'Access fixture',
          countryCode: 'XK',
        },
        { id: homeTenantId, name: 'Home fixture', legalName: 'Home fixture', countryCode: 'MK' },
      ]);
      const now = new Date();
      await dbAdmin
        .insert(user)
        .values({ ...actor, emailVerified: true, createdAt: now, updatedAt: now });
      mocks.getSession.mockResolvedValue({ user: { ...actor, accessTenantId }, session: {} });

      const posture = await withTenantAuthority(accessAuthority, tx =>
        tx.execute<{ role: string; bypass: boolean; superuser: boolean }>(
          sql`select current_user as role, rolbypassrls as bypass, rolsuper as superuser
              from pg_roles where rolname = current_user`
        )
      );
      expect(posture[0]).toEqual({ role: runtimeUrl.username, bypass: false, superuser: false });
      await expect(getMemberNotes({ memberId: actorId })).resolves.toEqual({
        success: false,
        code: 'FORBIDDEN',
        error: 'Forbidden',
      });
      expect(mocks.captureException).not.toHaveBeenCalled();

      const rows = await withTenantAuthority(accessAuthority, async tx =>
        tx.select().from(auditLog).where(byRefusal)
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        actorId,
        actorRole: 'member',
        tenantId: accessTenantId,
        action: 'action.refused',
        entityType: 'server_action',
        entityId: operation,
      });
      expect(rows[0]?.metadata).toEqual({
        code: 'FORBIDDEN',
        basis: 'role',
        subject: { type: 'member', id: actorId },
      });
      const allRows = await dbAdmin.select({ id: auditLog.id }).from(auditLog).where(byRefusal);
      expect(allRows).toEqual([{ id: rows[0]?.id }]);
      const hiddenRows = await withTenantAuthority(homeAuthority, async tx =>
        tx.select({ id: auditLog.id }).from(auditLog).where(byRefusal)
      );
      expect(hiddenRows).toEqual([]);
    } finally {
      await dbAdmin.delete(auditLog).where(eq(auditLog.actorId, actorId));
      await dbAdmin.delete(user).where(eq(user.id, actorId));
      await dbAdmin.delete(tenants).where(inArray(tenants.id, [accessTenantId, homeTenantId]));
      vi.unstubAllEnvs();
    }
  });

  it.each([
    { accessCountry: 'MK', homeCountry: 'XK' },
    { accessCountry: 'XK', homeCountry: 'MK' },
  ])(
    'assigns a claim only for staff in $accessCountry and audits the wrapper refusal',
    async ({ accessCountry, homeCountry }) => {
      await useDisposableRefusalTarget();
      const { and, auditLog, claims, dbAdmin, eq, inArray, tenants, user } =
        await import('@interdomestik/database');
      const { assertRlsConnectionRoleReady } = await import('@interdomestik/database/db');
      const { withTenantAuthority } =
        await import('@interdomestik/database/tenant-authority-context');
      const { mintTestTenantAuthority } =
        await import('@interdomestik/database/testing/tenant-authority');
      const { assignClaim } = await import('@/actions/staff-claims.core');
      await assertRlsConnectionRoleReady();

      const token = process.env.S8_STAFF_DETAIL_RUN_TOKEN!;
      expect(token).toMatch(/^[a-f0-9]{16}$/);
      const prefix = `wp16-assign-${token}-${accessCountry.toLowerCase()}`;
      const accessTenant = `${prefix}-access`;
      const homeTenant = `${prefix}-home`;
      const claimId = `${prefix}-claim`;
      const now = new Date('2026-01-02T00:00:00Z');
      const actor = (label: string, tenantId: string, role: 'staff' | 'member' | 'agent') => ({
        id: `${prefix}-${label}`,
        tenantId,
        role,
        name: label,
        email: `${prefix}-${label}@example.test`,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      });
      const staff = actor('staff', accessTenant, 'staff');
      const claimOwner = actor('owner', accessTenant, 'member');
      const nonStaff = actor('non-staff', homeTenant, 'member');
      const otherMember = actor('other-member', accessTenant, 'member');
      const foreignStaff = actor('foreign-staff', homeTenant, 'staff');
      const agent = actor('agent', accessTenant, 'agent');
      const actors = [staff, claimOwner, nonStaff, otherMember, foreignStaff, agent];
      const access = mintTestTenantAuthority(accessTenant);
      const home = mintTestTenantAuthority(homeTenant);
      const assignment = () =>
        dbAdmin
          .select({
            staffId: claims.staffId,
            assignedAt: claims.assignedAt,
            assignedById: claims.assignedById,
            updatedAt: claims.updatedAt,
          })
          .from(claims)
          .where(eq(claims.id, claimId));
      const assignmentAudits = () =>
        dbAdmin
          .select({ actorId: auditLog.actorId, tenantId: auditLog.tenantId })
          .from(auditLog)
          .where(and(eq(auditLog.entityId, claimId), eq(auditLog.action, 'claim.assigned')));
      const refusalFilter = and(
        eq(auditLog.actorId, nonStaff.id),
        eq(auditLog.action, 'action.refused'),
        eq(auditLog.entityId, 'staffClaims.assign')
      );
      const refusals = (authority: typeof access) =>
        withTenantAuthority(authority, tx => tx.select().from(auditLog).where(refusalFilter));
      const signIn = (sessionActor: typeof nonStaff, accessTenantId = sessionActor.tenantId) => {
        mocks.getSession.mockResolvedValue({
          user: { ...sessionActor, accessTenantId },
          session: {},
        });
      };

      try {
        await dbAdmin.insert(tenants).values([
          {
            id: accessTenant,
            name: accessTenant,
            legalName: accessTenant,
            countryCode: accessCountry,
          },
          { id: homeTenant, name: homeTenant, legalName: homeTenant, countryCode: homeCountry },
        ]);
        await dbAdmin.insert(user).values(actors);
        await dbAdmin.insert(claims).values({
          id: claimId,
          tenantId: accessTenant,
          userId: claimOwner.id,
          agentId: agent.id,
          title: 'Submitted assignment witness',
          companyName: 'Synthetic insurer',
          category: 'property',
          caseLifecycleState: 'submitted',
        });
        const before = await assignment();
        expect(before).toEqual([
          { assignedAt: null, assignedById: null, staffId: null, updatedAt: expect.any(Date) },
        ]);

        signIn(nonStaff, accessTenant);
        await expect(assignClaim(claimId)).resolves.toMatchObject({
          code: 'FORBIDDEN',
          success: false,
        });
        expect(await assignment()).toEqual(before);
        expect(await assignmentAudits()).toEqual([]);
        const rows = await refusals(access);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          actorId: nonStaff.id,
          actorRole: 'member',
          tenantId: accessTenant,
          entityType: 'server_action',
          metadata: { basis: 'role', code: 'FORBIDDEN', subject: { type: 'claim', id: claimId } },
        });
        expect(await refusals(home)).toEqual([]);
        expect(
          await dbAdmin.select({ id: auditLog.id }).from(auditLog).where(refusalFilter)
        ).toEqual([{ id: rows[0]?.id }]);

        signIn(foreignStaff);
        await expect(assignClaim(claimId)).resolves.toMatchObject({
          code: 'NOT_FOUND',
          success: false,
        });
        expect(await assignment()).toEqual(before);
        expect(await assignmentAudits()).toEqual([]);

        signIn(staff);
        await expect(assignClaim(claimId)).resolves.toEqual({ success: true });
        const [assigned] = await assignment();
        expect(assigned).toMatchObject({
          assignedAt: expect.any(Date),
          assignedById: staff.id,
          staffId: staff.id,
        });
        expect(assigned?.updatedAt).toEqual(assigned?.assignedAt);
        expect(await assignmentAudits()).toEqual([{ actorId: staff.id, tenantId: accessTenant }]);
        const { proveOfficeDocumentRead } = await import('./office-document-read.test-support');
        await proveOfficeDocumentRead({
          accessTenant,
          homeTenant,
          claimId,
          ownerId: claimOwner.id,
          staffId: staff.id,
          foreignStaffId: foreignStaff.id,
          otherMemberId: otherMember.id,
          agentId: agent.id,
        });
      } finally {
        const ids = actors.map(item => item.id);
        await dbAdmin.delete(auditLog).where(inArray(auditLog.actorId, ids));
        await dbAdmin.delete(claims).where(eq(claims.id, claimId));
        await dbAdmin.delete(user).where(inArray(user.id, ids));
        await dbAdmin.delete(tenants).where(inArray(tenants.id, [accessTenant, homeTenant]));
        vi.unstubAllEnvs();
      }
    }
  );
});
