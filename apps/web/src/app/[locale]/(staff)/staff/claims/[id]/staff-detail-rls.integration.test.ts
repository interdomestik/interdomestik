import { describe, expect, it, vi } from 'vitest';
import { proveStaffQueueBound } from './__tests__/staff-queue-bound.fixture';
import { proveStaffQueue } from './__tests__/staff-queue-rls.fixture';

// Explicit runner: pnpm db:rls:test:staff-detail (scripts/staff-detail-rls.md).
const enabled =
  process.env.S8_STAFF_DETAIL_DB_PROOF === '1' || process.env.REQUIRE_RLS_INTEGRATION === '1';

describe.skipIf(!enabled)('mounted staff detail with a restricted database role', () => {
  it('reads attributed history, denies other assignments, tenants and drafts, and clears context', async () => {
    // The web Vitest config supplies an inert DATABASE_URL for ordinary unit tests.
    // This opt-in proof uses the explicit local E2E database target instead.
    const adminConnectionUrl = process.env.E2E_DATABASE_URL!;
    const adminUrl = new URL(adminConnectionUrl);
    const rlsUrl = new URL(process.env.DATABASE_URL_RLS!);
    expect(adminUrl.hostname).toBe('127.0.0.1');
    expect(rlsUrl.hostname).toBe('127.0.0.1');
    expect(rlsUrl.username).not.toBe(adminUrl.username);
    expect(rlsUrl.pathname).toBe(adminUrl.pathname);
    vi.stubEnv('DATABASE_URL', adminConnectionUrl);
    expect(process.env.DATABASE_URL).toBe(adminConnectionUrl);
    expect(process.env.DB_MAX_CONNECTIONS).toBe('1');

    const { claimStageHistory, claims, dbAdmin, dbRls, inArray, sql, tenants, user } =
      await import('@interdomestik/database');
    const { withTenantAuthority } =
      await import('@interdomestik/database/tenant-authority-context');
    const { assertRlsConnectionRoleReady } = await import('@interdomestik/database/db');
    await assertRlsConnectionRoleReady();
    const { countStaffClaims, getStaffClaimDetail, getStaffClaimsList } =
      await import('@interdomestik/domain-claims');
    const { getPublicStatusHistoryCore, getStaffClaimDetailsCore } = await import('./_core');
    const { mintTestTenantAuthority } =
      await import('@interdomestik/database/testing/tenant-authority');

    const token = process.env.S8_STAFF_DETAIL_RUN_TOKEN!;
    expect(token).toMatch(/^[a-f0-9]{16}$/);
    const prefix = `s8-staff-detail-${token}`;
    const homeTenantId = `${prefix}-ks`;
    const otherTenantId = `${prefix}-mk`;
    const staffId = `${prefix}-staff`;
    const otherStaffId = `${prefix}-other-staff`;
    const memberId = `${prefix}-member`;
    const foreignMemberId = `${prefix}-foreign-member`;
    const assignedClaimId = `${prefix}-assigned`;
    const memberDraftId = `${prefix}-draft`;
    const otherClaimId = `${prefix}-other`;
    const foreignClaimId = `${prefix}-foreign`;
    const publicHistoryId = `${prefix}-public`;
    const privateHistoryId = `${prefix}-private`;
    const foreignHistoryId = `${prefix}-foreign-history`;
    const now = new Date('2026-01-02T00:00:00.000Z');
    const userIds = [staffId, otherStaffId, memberId, foreignMemberId];
    const staffKs = mintTestTenantAuthority(homeTenantId, { userId: staffId, role: 'staff' });
    const staffMk = mintTestTenantAuthority(otherTenantId, { userId: staffId, role: 'staff' });
    const claimIds = [assignedClaimId, memberDraftId, otherClaimId, foreignClaimId];
    const historyIds = [publicHistoryId, privateHistoryId, foreignHistoryId];

    try {
      const posture = await withTenantAuthority(staffKs, tx =>
        tx.execute<{ role: string; bypass: boolean; superuser: boolean }>(
          sql`select current_user as role, rolbypassrls as bypass, rolsuper as superuser from pg_roles where rolname = current_user`
        )
      );
      expect(posture[0]).toMatchObject({ bypass: false, superuser: false });
      expect(posture[0]?.role).toBe(rlsUrl.username);

      await dbAdmin.insert(tenants).values([
        {
          id: homeTenantId,
          name: 'Staff proof KS',
          legalName: 'Staff proof KS',
          countryCode: 'XK',
        },
        {
          id: otherTenantId,
          name: 'Staff proof MK',
          legalName: 'Staff proof MK',
          countryCode: 'MK',
        },
      ]);
      await dbAdmin.insert(user).values(
        [
          { id: staffId, tenantId: homeTenantId, name: 'Fixture Staff', role: 'staff' },
          { id: otherStaffId, tenantId: homeTenantId, name: 'Fixture Other Staff', role: 'staff' },
          { id: memberId, tenantId: homeTenantId, name: 'Fixture Member', role: 'member' },
          {
            id: foreignMemberId,
            tenantId: otherTenantId,
            name: 'Foreign Fixture Member',
            role: 'member',
          },
        ].map(actor => ({
          ...actor,
          email: `${actor.id}@example.test`,
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        }))
      );
      await dbAdmin.insert(claims).values([
        {
          id: assignedClaimId,
          tenantId: homeTenantId,
          userId: memberId,
          staffId,
          title: 'Assigned fixture',
          category: 'property',
          companyName: 'Fixture',
          // Submitted work: staff scopes exclude member drafts (the column default).
          caseLifecycleState: 'submitted',
        },
        {
          id: memberDraftId,
          tenantId: homeTenantId,
          userId: memberId,
          staffId,
          title: 'Member draft fixture',
          category: 'property',
          companyName: 'Fixture',
          caseLifecycleState: 'draft',
        },
        {
          id: otherClaimId,
          tenantId: homeTenantId,
          userId: memberId,
          staffId: otherStaffId,
          title: 'Other assignment fixture',
          category: 'property',
          companyName: 'Fixture',
          // Submitted work: staff scopes exclude member drafts (the column default).
          caseLifecycleState: 'submitted',
        },
        {
          id: foreignClaimId,
          tenantId: otherTenantId,
          userId: foreignMemberId,
          staffId,
          title: 'Foreign fixture',
          category: 'property',
          companyName: 'Fixture',
          // Submitted work: staff scopes exclude member drafts (the column default).
          caseLifecycleState: 'submitted',
        },
      ]);
      await dbAdmin.insert(claimStageHistory).values([
        {
          id: publicHistoryId,
          tenantId: homeTenantId,
          claimId: assignedClaimId,
          toStatus: 'submitted',
          changedById: otherStaffId,
          changedByRole: 'staff',
          note: 'Public fixture note',
          isPublic: true,
          createdAt: now,
        },
        {
          id: privateHistoryId,
          tenantId: homeTenantId,
          claimId: assignedClaimId,
          toStatus: 'submitted',
          changedById: otherStaffId,
          changedByRole: 'staff',
          note: 'Private fixture note',
          isPublic: false,
          createdAt: now,
        },
        {
          id: foreignHistoryId,
          tenantId: otherTenantId,
          claimId: foreignClaimId,
          toStatus: 'submitted',
          changedById: foreignMemberId,
          changedByRole: 'member',
          note: 'Foreign fixture note',
          isPublic: true,
          createdAt: now,
        },
      ]);

      // The reader's actor, role and branch come from the authority's principal.
      const detail = await getStaffClaimDetail({ claimId: assignedClaimId, authority: staffKs });
      expect(detail?.member).toMatchObject({ id: memberId, fullName: 'Fixture Member' });
      expect(detail?.claim.title).toBe('Assigned fixture');

      const mountedDetail = await getStaffClaimDetailsCore({
        claimId: assignedClaimId,
        staffId,
        authority: staffKs,
      });
      expect(mountedDetail.kind).toBe('ok');
      if (mountedDetail.kind === 'ok') {
        expect(mountedDetail.claim).toMatchObject({ user: { id: memberId } });
        expect(mountedDetail.stageHistory).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              id: publicHistoryId,
              changedByName: 'Fixture Other Staff',
              changedByEmail: `${otherStaffId}@example.test`,
            }),
          ])
        );
      }

      const publicHistory = await getPublicStatusHistoryCore({
        claimId: assignedClaimId,
        authority: staffKs,
      });
      expect(publicHistory.map(entry => entry.id)).toEqual([publicHistoryId]);
      expect(publicHistory[0]?.note).toBe('Public fixture note');

      // A staff assignment must not reveal the member's draft in the queue or by ID.
      const queue = await getStaffClaimsList({ authority: staffKs, limit: 10 });
      const queueIds = queue?.map(claim => claim.id);
      expect(queueIds).toContain(assignedClaimId);
      expect(queueIds).not.toContain(memberDraftId);
      await expect(countStaffClaims({ authority: staffKs })).resolves.toBe(1);
      await expect(
        getStaffClaimsList({ authority: staffKs, limit: 1, offset: 1 })
      ).resolves.toEqual([]);
      await expect(
        countStaffClaims({ authority: staffKs, search: 'Other assignment' })
      ).resolves.toBe(0);
      expect(await getStaffClaimDetail({ claimId: memberDraftId, authority: staffKs })).toBeNull();
      expect(
        await getStaffClaimDetailsCore({ claimId: memberDraftId, staffId, authority: staffKs })
      ).toEqual({ kind: 'not_found' });

      expect(await getStaffClaimDetail({ claimId: otherClaimId, authority: staffKs })).toBeNull();
      expect(await getStaffClaimDetail({ claimId: foreignClaimId, authority: staffKs })).toBeNull();
      expect(
        await getStaffClaimDetailsCore({
          claimId: otherClaimId,
          staffId,
          authority: staffKs,
        })
      ).toEqual({ kind: 'not_found' });
      expect(
        await getStaffClaimDetailsCore({
          claimId: foreignClaimId,
          staffId,
          authority: staffKs,
        })
      ).toEqual({ kind: 'not_found' });
      expect(
        await getPublicStatusHistoryCore({
          claimId: foreignClaimId,
          authority: staffKs,
        })
      ).toEqual([]);

      // This reader is called only after page admission. Switching tenants in a
      // separate transaction must reveal only that tenant's own public row.
      const foreignHistory = await getPublicStatusHistoryCore({
        claimId: foreignClaimId,
        authority: staffMk,
      });
      expect(foreignHistory.map(entry => entry.id)).toEqual([foreignHistoryId]);

      await proveStaffQueue({
        prefix,
        homeTenantId,
        otherTenantId,
        staffId,
        otherStaffId,
        memberId,
        foreignMemberId,
      });
      await proveStaffQueueBound({ prefix, homeTenantId, staffId, memberId });

      const after = await dbRls.execute<{ tenant: string | null }>(
        sql`select nullif(current_setting('app.current_tenant_id', true), '') as tenant`
      );
      expect(after[0]?.tenant).toBeNull();
    } finally {
      await dbAdmin.delete(claimStageHistory).where(inArray(claimStageHistory.id, historyIds));
      await dbAdmin.delete(claims).where(inArray(claims.id, claimIds));
      await dbAdmin.delete(user).where(inArray(user.id, userIds));
      await dbAdmin.delete(tenants).where(inArray(tenants.id, [homeTenantId, otherTenantId]));
      vi.unstubAllEnvs();
    }
  });
});
