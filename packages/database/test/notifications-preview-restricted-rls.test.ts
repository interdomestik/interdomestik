import assert from 'node:assert/strict';
import test from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import { notificationPreviewRestrictions, notifications, user } from '../src/schema';
import { grantTablePrivileges } from './activity-access-rls.support';
import { KS_TENANT_ID, openS8RestrictedSession } from './s8-claim-restricted-rls.fixture';

// WP-11: the inbox reader joins each notification's preview restriction. Under the restricted role
// it returns only the session user's rows of its tenant, with the flag as stored: null for a row
// WP-11 did not flag, else the stored boolean. Staff-only notices follow the reader's current role.
test('the notification inbox under the restricted role', async t => {
  const session = await openS8RestrictedSession(t, {
    DB_MAX_CONNECTIONS: process.env.DB_MAX_CONNECTIONS ?? '1',
  });
  if (!session) return;
  try {
    await t.test(
      'the inbox reader returns only its user’s rows with their stored preview flags',
      async () => {
        const { adminDb, fixture } = session;
        const owner = fixture.ks.userId;
        const neighbour = 'wp11-inbox-neighbour';
        const ids = {
          unflagged: 'wp11-inbox-unflagged',
          open: 'wp11-inbox-open',
          restricted: 'wp11-inbox-restricted',
          neighbour: 'wp11-inbox-neighbour-row',
        };
        // A staff account demoted between two requests of the same login.
        const demoted = 'wp11-inbox-demoted';
        const demotedIds = {
          staffNotice: 'wp11-inbox-demoted-staff-notice',
          staffSla: 'wp11-inbox-demoted-staff-sla',
          seasonal: 'wp11-inbox-demoted-seasonal',
          ordinary: 'wp11-inbox-demoted-ordinary',
        };
        let revoke: (() => Promise<void>) | undefined;
        try {
          revoke = await grantTablePrivileges(adminDb, [
            ['select', 'notifications'],
            ['select', 'office_agent_contact_requests'],
            ['select', 'agent_clients'],
            ['select', 'user'],
            ['select', 'branches'],
            ['select', 'claim'],
            ['select', 'notification_preview_restrictions'],
          ]);
          const account = (id: string, name: string, role: string) => ({
            id,
            tenantId: KS_TENANT_ID,
            name,
            email: `${id}@example.test`,
            emailVerified: true,
            role,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
          await adminDb
            .insert(user)
            .values([
              account(neighbour, 'Neighbour', 'member'),
              account(demoted, 'Demoted', 'staff'),
            ]);
          const inbox = (
            id: string,
            userId: string,
            minute: number,
            type = 'new_message',
            actionUrl = '/member'
          ) => ({
            id,
            tenantId: KS_TENANT_ID,
            userId,
            type,
            title: 'New Message',
            content: 'Update',
            actionUrl,
            createdAt: new Date(Date.UTC(2026, 10, 23, 10, minute)),
          });
          await adminDb
            .insert(notifications)
            .values([
              inbox(ids.unflagged, owner, 1),
              inbox(ids.open, owner, 2),
              inbox(ids.restricted, owner, 3),
              inbox(ids.neighbour, neighbour, 4),
              inbox(
                demotedIds.staffNotice,
                demoted,
                5,
                'staff_claim_submitted',
                '/staff/claims/c1'
              ),
              inbox(demotedIds.staffSla, demoted, 6, 'sla_warning', '/staff/claims/c2'),
              inbox(demotedIds.seasonal, demoted, 7, 'sla_warning', '/dashboard'),
              inbox(demotedIds.ordinary, demoted, 8),
            ]);
          await adminDb.insert(notificationPreviewRestrictions).values([
            { tenantId: KS_TENANT_ID, notificationId: ids.open, restricted: false },
            { tenantId: KS_TENANT_ID, notificationId: ids.restricted, restricted: true },
            { tenantId: KS_TENANT_ID, notificationId: ids.neighbour, restricted: false },
          ]);

          const [{ getNotificationsCore }, { mintTestTenantAuthority }] = await Promise.all([
            import('../../domain-communications/src/notifications/get'),
            import('../src/testing/tenant-authority'),
          ]);
          const rows = await getNotificationsCore({
            session: { user: { id: owner, role: 'member', tenantId: KS_TENANT_ID } },
            authority: mintTestTenantAuthority(KS_TENANT_ID, { userId: owner, role: 'member' }),
          });
          const ours = rows
            .filter(row => Object.values(ids).includes(row.id))
            .map(row => ({ id: row.id, previewRestricted: row.previewRestricted }));
          // Newest first; the neighbour's row of the same tenant is not returned.
          assert.deepEqual(ours, [
            { id: ids.restricted, previewRestricted: true },
            { id: ids.open, previewRestricted: false },
            { id: ids.unflagged, previewRestricted: null },
          ]);
          assert.ok(rows.every(row => row.userId === owner && row.tenantId === KS_TENANT_ID));

          // Each request of the same login loads the stored user and mints its authority from that row,
          // as the session reader does; the stored role changes between the two requests.
          const readAsLogin = async () => {
            const [stored] = await adminDb
              .select({ role: user.role })
              .from(user)
              .where(eq(user.id, demoted));
            assert.ok(stored);
            const inboxRows = await getNotificationsCore({
              session: { user: { id: demoted, role: stored.role, tenantId: KS_TENANT_ID } },
              authority: mintTestTenantAuthority(KS_TENANT_ID, {
                userId: demoted,
                role: stored.role,
                purpose: 'session',
              }),
            });
            return inboxRows.map(row => row.id);
          };
          assert.deepEqual(await readAsLogin(), [
            demotedIds.ordinary,
            demotedIds.seasonal,
            demotedIds.staffSla,
            demotedIds.staffNotice,
          ]);
          await adminDb.update(user).set({ role: 'member' }).where(eq(user.id, demoted));
          // Staff notices are gone; the seasonal sla_warning reminder and the ordinary row stay.
          assert.deepEqual(await readAsLogin(), [demotedIds.ordinary, demotedIds.seasonal]);
        } finally {
          try {
            await adminDb
              .delete(notifications)
              .where(
                inArray(notifications.id, [...Object.values(ids), ...Object.values(demotedIds)])
              );
            await adminDb.delete(user).where(inArray(user.id, [neighbour, demoted]));
          } finally {
            await revoke?.();
          }
        }
      }
    );
  } finally {
    await session.close();
  }
});
