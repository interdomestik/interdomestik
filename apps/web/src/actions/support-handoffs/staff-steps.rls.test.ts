import { describe, expect, it, vi } from 'vitest';

// Explicit runner: pnpm db:rls:test:staff-detail (scripts/run-staff-detail-rls.mjs). It checks the
// disposable target and provisions the restricted login that the steps run under.
const enabled =
  process.env.S8_STAFF_DETAIL_DB_PROOF === '1' || process.env.REQUIRE_RLS_INTEGRATION === '1';

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@sentry/nextjs', () => ({
  captureException: vi.fn(),
  setUser: vi.fn(),
  setTag: vi.fn(),
}));

const STEPS = [
  { step: 'accept', event: 'support_handoff.accepted' },
  { step: 'reassign', event: 'support_handoff.reassigned' },
  { step: 'close', event: 'support_handoff.closed' },
  { step: 'response', event: 'support_handoff.public_response_updated' },
] as const;

describe.skipIf(!enabled)('staff handoff steps under the restricted database role', () => {
  it.each(STEPS)('$step changes only the own handoff and audits it', async ({ step, event }) => {
    const adminUrl = new URL(process.env.E2E_DATABASE_URL!);
    const runtimeUrl = new URL(process.env.DATABASE_URL_RLS!);
    expect(adminUrl.hostname).toBe('127.0.0.1');
    expect(runtimeUrl.host).toBe(adminUrl.host);
    expect(runtimeUrl.pathname).toBe(adminUrl.pathname);
    expect(runtimeUrl.username).not.toBe(adminUrl.username);
    const { assertDisposableUrl } =
      await import('../../../../../packages/database/src/disposable-client');
    assertDisposableUrl(adminUrl.href);
    assertDisposableUrl(runtimeUrl.href);
    vi.stubEnv('DATABASE_URL', adminUrl.href);

    const { auditLog, branches, dbAdmin, eq, inArray, notifications, sql } =
      await import('@interdomestik/database');
    const { supportHandoffFirstResponses, supportHandoffs, tenants, user } =
      await import('@interdomestik/database');
    const { assertRlsConnectionRoleReady } = await import('@interdomestik/database/db');
    const { withTenantAuthority } =
      await import('@interdomestik/database/tenant-authority-context');
    const { mintTestTenantAuthority } =
      await import('@interdomestik/database/testing/tenant-authority');
    const { acceptSupportHandoff, closeSupportHandoff, reassignSupportHandoff } =
      await import('./lifecycle');
    const { sendSupportHandoffPublicResponse } = await import('./response');
    await assertRlsConnectionRoleReady();

    const token = process.env.S8_STAFF_DETAIL_RUN_TOKEN!;
    expect(token).toMatch(/^[a-f0-9]{16}$/);
    const prefix = `handoff-steps-${token}-${step}`;
    const [tenantId, foreignTenantId] = [`${prefix}-ks`, `${prefix}-mk`];
    const now = new Date('2026-01-02T00:00:00Z');
    const branch = (label: string, owner: string) => ({
      id: `${prefix}-${label}`,
      tenantId: owner,
      name: label,
      slug: `${prefix}-${label}`,
    });
    const own = branch('own', tenantId);
    const other = branch('other', tenantId);
    const foreign = branch('foreign', foreignTenantId);
    const person = (label: string, role: string, home: typeof own) => ({
      id: `${prefix}-${label}`,
      tenantId: home.tenantId,
      branchId: home.id,
      role,
      name: label,
      email: `${prefix}-${label}@example.test`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    const member = person('member', 'member', own);
    const owner = person('owner', 'staff', own);
    const colleague = person('colleague', 'staff', own);
    const manager = person('manager', 'branch_manager', own);
    const otherStaff = person('other-staff', 'staff', other);
    const otherColleague = person('other-colleague', 'staff', other);
    const foreignStaff = person('foreign-staff', 'staff', foreign);
    const foreignColleague = person('foreign-colleague', 'staff', foreign);
    // Still assigned to a handoff of the old branch after a move: only the branch refuses this one.
    const movedOwner = person('moved-owner', 'staff', other);
    const people = [member, owner, colleague, manager, otherStaff, otherColleague, movedOwner];
    people.push(foreignStaff, foreignColleague);
    const peopleIds = people.map(item => item.id);

    const isOpen = step === 'accept';
    const handoff = (label: string, publicResponseVersion: number) => ({
      id: `${prefix}-${label}`,
      tenantId,
      branchId: own.id,
      memberId: member.id,
      subject: `${step} ${label}`,
      message: 'Synthetic handoff',
      urgency: 'normal',
      trustRisk: 'low',
      status: isOpen ? 'open' : 'accepted',
      staffId: isOpen ? null : owner.id,
      lifecycleVersion: 3,
      publicResponseVersion,
      createdAt: now,
      updatedAt: now,
    });
    const answered = handoff('session-branch', 1);
    const untouched = handoff('stored-branch', 0);
    const leftBehind = { ...handoff('moved-owner', 1), staffId: isOpen ? null : movedOwner.id };
    const handoffIds = [answered.id, untouched.id];
    const allHandoffIds = [...handoffIds, leftBehind.id];

    const actions = {
      accept: acceptSupportHandoff,
      reassign: reassignSupportHandoff,
      close: closeSupportHandoff,
      response: sendSupportHandoffPublicResponse,
    };
    const signIn = (actor: Omit<typeof owner, 'branchId'> & { branchId: string | null }) =>
      mocks.getSession.mockResolvedValue({ session: {}, user: actor });
    const run = (handoffId: string, expectedVersion: number, nextStaffId: string) => {
      const fields: Record<string, string> = {
        handoffId,
        expectedVersion: String(expectedVersion),
        ...(step === 'reassign' && { nextStaffId, reason: 'On leave' }),
        ...(step === 'close' && { reason: 'Resolved' }),
        ...(step === 'response' && { publicResponse: 'An answer' }),
      };
      const data = new FormData();
      for (const [name, value] of Object.entries(fields)) data.set(name, value);
      return actions[step](null, data);
    };
    const current = (row: typeof answered) =>
      step === 'response' ? row.publicResponseVersion : row.lifecycleVersion;
    const rows = (id: string) =>
      dbAdmin.select().from(supportHandoffs).where(eq(supportHandoffs.id, id));
    const audits = async (action: string) =>
      (await dbAdmin.select().from(auditLog).where(inArray(auditLog.actorId, peopleIds))).filter(
        row => row.action === action
      );

    try {
      await dbAdmin.insert(tenants).values([
        { id: tenantId, name: tenantId, legalName: tenantId, countryCode: 'XK' },
        { id: foreignTenantId, name: prefix, legalName: prefix, countryCode: 'MK' },
      ]);
      await dbAdmin.insert(branches).values([own, other, foreign]);
      await dbAdmin.insert(user).values(people);
      await dbAdmin.insert(supportHandoffs).values([answered, untouched, leftBehind]);

      const posture = await withTenantAuthority(mintTestTenantAuthority(tenantId), tx =>
        tx.execute<{ role: string; bypass: boolean; superuser: boolean }>(
          sql`select current_user as role, rolbypassrls as bypass, rolsuper as superuser
              from pg_roles where rolname = current_user`
        )
      );
      expect(posture[0]).toEqual({ role: runtimeUrl.username, bypass: false, superuser: false });

      const before = await rows(answered.id);
      expect(before).toHaveLength(1);
      const version = current(answered);
      const refusals = [
        { who: manager, version, next: colleague, code: 'FORBIDDEN' },
        { who: foreignStaff, version, next: foreignColleague, code: 'CONFLICT' },
        { who: otherStaff, version, next: otherColleague, code: 'CONFLICT' },
        { who: owner, version: version - 1, next: colleague, code: 'CONFLICT' },
        // Accept takes an open handoff, which has no owner yet.
        ...(isOpen ? [] : [{ who: colleague, version, next: owner, code: 'CONFLICT' }]),
      ];
      for (const refusal of refusals) {
        signIn(refusal.who);
        await expect(
          run(answered.id, refusal.version, refusal.next.id),
          refusal.who.name
        ).resolves.toMatchObject({ success: false, code: refusal.code });
        expect(await rows(answered.id), refusal.who.name).toEqual(before);
        expect(await audits(event), refusal.who.name).toEqual([]);
      }
      const kept = await rows(leftBehind.id);
      expect(kept).toHaveLength(1);
      signIn(movedOwner);
      await expect(
        run(leftBehind.id, current(leftBehind), otherColleague.id),
        movedOwner.name
      ).resolves.toMatchObject({ success: false, code: 'CONFLICT' });
      expect(await rows(leftBehind.id)).toEqual(kept);
      expect(await audits(event)).toEqual([]);
      expect(await audits('action.refused')).toEqual([
        expect.objectContaining({ actorId: manager.id, actorRole: 'branch_manager', tenantId }),
      ]);

      const change = {
        accept: { status: 'accepted', staffId: owner.id, acceptedById: owner.id },
        reassign: {
          status: 'accepted',
          staffId: colleague.id,
          reassignedById: owner.id,
          reassignReason: 'On leave',
        },
        close: { status: 'closed', closedById: owner.id, closeReason: 'Resolved' },
        response: { publicResponse: 'An answer', publicResponseById: owner.id },
      }[step];
      const successes = [
        { row: answered, branchId: own.id },
        { row: untouched, branchId: null },
      ];
      for (const { row, branchId } of successes) {
        signIn({ ...owner, branchId });
        await expect(run(row.id, current(row), colleague.id)).resolves.toEqual({ success: true });
        const isResponse = step === 'response';
        expect(await rows(row.id)).toEqual([
          expect.objectContaining({
            ...change,
            tenantId,
            branchId: own.id,
            lifecycleVersion: row.lifecycleVersion + (isResponse ? 0 : 1),
            publicResponseVersion: row.publicResponseVersion + (isResponse ? 1 : 0),
          }),
        ]);
      }
      const written = await audits(event);
      expect(written).toHaveLength(handoffIds.length);
      expect(new Set(written.map(row => row.entityId))).toEqual(new Set(handoffIds));
      for (const row of written)
        expect(row).toMatchObject({
          actorId: owner.id,
          actorRole: 'staff',
          entityType: 'support_handoff',
          tenantId,
        });

      const firstResponses = await dbAdmin
        .select({
          handoffId: supportHandoffFirstResponses.handoffId,
          tenantId: supportHandoffFirstResponses.tenantId,
        })
        .from(supportHandoffFirstResponses)
        .where(inArray(supportHandoffFirstResponses.handoffId, handoffIds));
      expect(firstResponses).toEqual(
        step === 'response' ? [{ handoffId: untouched.id, tenantId }] : []
      );
    } finally {
      await dbAdmin.delete(auditLog).where(inArray(auditLog.actorId, peopleIds));
      await dbAdmin.delete(notifications).where(inArray(notifications.userId, peopleIds));
      await dbAdmin
        .delete(supportHandoffFirstResponses)
        .where(inArray(supportHandoffFirstResponses.handoffId, allHandoffIds));
      await dbAdmin.delete(supportHandoffs).where(inArray(supportHandoffs.id, allHandoffIds));
      await dbAdmin.delete(user).where(inArray(user.id, peopleIds));
      await dbAdmin.delete(branches).where(inArray(branches.id, [own.id, other.id, foreign.id]));
      await dbAdmin.delete(tenants).where(inArray(tenants.id, [tenantId, foreignTenantId]));
      vi.unstubAllEnvs();
    }
  });
});
