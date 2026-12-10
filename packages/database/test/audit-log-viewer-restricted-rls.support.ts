import { inArray, sql } from 'drizzle-orm';

import { auditLog, branches, user } from '../src/schema';
import { type Cleanups, grantTablePrivileges } from './activity-access-rls.support';
import {
  KS_TENANT_ID,
  MK_TENANT_ID,
  type S8RestrictedSession,
} from './s8-claim-restricted-rls.fixture';

// Seed for the audit viewer proof: two tenants, their actors and branches, and audit rows that
// cross tenants through the actor and branch joins, plus rows on the Europe/Skopje DST days.

type Seed = {
  name: string;
  tenantId: string;
  actorId: string | null;
  action: string;
  // 'YYYY-MM-DD HH:MM:SS' read as a UTC wall time, or null for a row without a timestamp.
  at: string | null;
};

export function auditViewerFixture(session: S8RestrictedSession) {
  const { adminDb, fixture } = session;
  const token = fixture.newId('avrls').toLowerCase().replaceAll('_', '-');
  const id = (name: string) => `${token}-${name}`;
  const ids = {
    branchKs: id('branch-ks'),
    branchMk: id('branch-mk'),
    actorKs: id('actor-ks'),
    actorMk: id('actor-mk'),
    actorKsForeignBranch: id('actor-ks-foreign-branch'),
  };
  const action = {
    a: `avrls.${token}.a`,
    b: `avrls.${token}.b`,
    dst: `avrls.${token}.dst`,
    mk: `avrls.${token}.mk-only`,
  };
  const ks = KS_TENANT_ID;
  const mk = MK_TENANT_ID;
  const row = (
    name: string,
    tenantId: string,
    actorId: string | null,
    rowAction: string,
    at: string | null
  ): Seed => ({ name, tenantId, actorId, action: rowAction, at });
  const seeds: Seed[] = [
    row('k1', ks, ids.actorKs, action.a, '2026-12-01 10:00:00'),
    row('k2', ks, ids.actorKs, action.a, '2026-12-02 10:00:00'),
    row('k3', ks, ids.actorKs, action.b, '2026-12-03 10:00:00'),
    // A tenant-A audit row whose actor belongs to tenant B: the actor join must not resolve.
    row('k4', ks, ids.actorMk, action.b, '2026-12-04 10:00:00'),
    // A tenant-A actor whose branch belongs to tenant B: the branch join must not resolve.
    row('k5', ks, ids.actorKsForeignBranch, action.a, '2026-12-05 10:00:00'),
    // No timestamp: sorts as the oldest instead of vanishing.
    row('k6', ks, null, action.a, null),
    // Daylight saving days (23-hour and 25-hour local days) around the inclusive `to` bound.
    row('dstSpringIn', ks, null, action.dst, '2026-03-29 21:59:59'),
    row('dstSpringOut', ks, null, action.dst, '2026-03-29 22:30:00'),
    row('dstAutumnIn', ks, null, action.dst, '2026-10-25 22:30:00'),
    row('dstAutumnOut', ks, null, action.dst, '2026-10-25 23:00:00'),
    row('m1', mk, ids.actorMk, action.mk, '2026-12-03 10:00:00'),
    // Same action name as tenant A rows: the action filter must not cross tenants.
    row('m2', mk, ids.actorMk, action.a, '2026-12-06 10:00:00'),
  ];
  const auditId = (name: string) => id(`audit-${name}`);
  const nameOf = (itemId: string) => itemId.replace(`${token}-audit-`, '');
  const secret = `secret-metadata-${token}`;
  let revoke: (() => Promise<void>) | null = null;
  // Registered before the first write, so a failure part-way through seeding still cleans up.
  const cleanups: Cleanups = [
    () =>
      adminDb.delete(auditLog).where(
        inArray(
          auditLog.id,
          seeds.map(seed => auditId(seed.name))
        )
      ),
    () =>
      adminDb
        .delete(user)
        .where(inArray(user.id, [ids.actorKs, ids.actorMk, ids.actorKsForeignBranch])),
    () => adminDb.delete(branches).where(inArray(branches.id, [ids.branchKs, ids.branchMk])),
    async () => revoke?.(),
    () => session.close(),
  ];

  async function seed(): Promise<void> {
    revoke = await grantTablePrivileges(adminDb, [
      ['select', 'audit_log'],
      ['select', 'user'],
      ['select', 'branches'],
    ]);
    const now = new Date();
    await adminDb.insert(branches).values(
      [
        [ids.branchKs, ks],
        [ids.branchMk, mk],
      ].map(([branchId, tenantId]) => ({
        id: branchId,
        tenantId,
        name: `Branch ${tenantId}`,
        slug: branchId,
      }))
    );
    await adminDb.insert(user).values(
      [
        [ids.actorKs, ks, ids.branchKs, 'Actor KS'],
        [ids.actorMk, mk, ids.branchMk, 'Actor MK'],
        [ids.actorKsForeignBranch, ks, ids.branchMk, 'Actor KS foreign branch'],
      ].map(([userId, tenantId, branchId, name]) => ({
        id: userId,
        tenantId,
        branchId,
        name,
        role: 'admin',
        email: `${userId}@example.test`,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      }))
    );
    await adminDb.insert(auditLog).values(
      seeds.map(item => ({
        id: auditId(item.name),
        tenantId: item.tenantId,
        actorId: item.actorId,
        actorRole: 'admin',
        action: item.action,
        entityType: 'claim',
        entityId: `entity-${item.name}`,
        metadata: { note: secret },
        createdAt: item.at === null ? sql`null` : sql`${item.at}::timestamp`,
      }))
    );
  }

  return { ids, action, seeds, auditId, nameOf, secret, cleanups, seed };
}
