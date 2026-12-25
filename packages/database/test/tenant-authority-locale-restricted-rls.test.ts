import assert from 'node:assert/strict';
import test from 'node:test';

import { eq, inArray } from 'drizzle-orm';

import { user, userLocalePreferences } from '../src/schema';
import { grantTablePrivileges } from './activity-access-rls.support';
import { grantColumnPrivileges } from './column-grants.support';
import {
  KS_TENANT_ID,
  MK_TENANT_ID,
  openS8RestrictedSession,
} from './s8-claim-restricted-rls.fixture';

// WP-11: the recipient locale lives in `user_locale_preferences`. The save runs under the
// restricted role through `withTenantAuthority`, locks its user row FOR KEY SHARE and upserts one
// row per user; an absent user is a conflict.
test('saves the locale only when the session authority covers its own profile', async t => {
  const session = await openS8RestrictedSession(t, { DB_MAX_CONNECTIONS: '1' });
  if (!session) return;
  const { adminDb, fixture } = session;
  const { ks, mk } = fixture;
  const raceUser = 'wp11-locale-race';
  const lockUser = 'wp11-locale-lock';
  const users = [ks.userId, mk.userId, raceUser];
  let revokeColumns: (() => Promise<void>) | undefined;
  let revokeTable: (() => Promise<void>) | undefined;
  try {
    const [{ savePreferredLocale }, { mintTenantAuthority }] = await Promise.all([
      import('../../domain-communications/src/recipient-locale'),
      import('../src/tenant-authority'),
    ]);
    // The key-share lock needs UPDATE on one column of the user row.
    revokeColumns = await grantColumnPrivileges(adminDb, [
      ['select', 'user', ['id', 'tenant_id']],
      ['update', 'user', ['id']],
    ]);
    revokeTable = await grantTablePrivileges(adminDb, [
      ['select, insert, update', 'user_locale_preferences'],
    ]);
    await adminDb.update(user).set({ role: 'admin' }).where(eq(user.id, mk.userId));

    const readPreferences = () =>
      adminDb
        .select({ id: userLocalePreferences.userId, locale: userLocalePreferences.locale })
        .from(userLocalePreferences)
        .where(inArray(userLocalePreferences.userId, users))
        .orderBy(userLocalePreferences.userId);
    const before = await readPreferences();

    const admin = { id: mk.userId, role: 'admin', tenantId: MK_TENANT_ID };
    const authority = (tenantId: string, userId = admin.id) =>
      mintTenantAuthority({
        tenantId,
        purpose: 'session',
        principal: { userId, role: admin.role, branchId: null, agentId: null },
      });
    const crossHome = { user: { ...admin, accessTenantId: KS_TENANT_ID } };
    assert.equal(
      await savePreferredLocale(authority(KS_TENANT_ID), crossHome, 'mk'),
      'profile_scope_unavailable'
    );
    assert.equal(
      await savePreferredLocale(authority(KS_TENANT_ID, ks.userId), crossHome, 'mk'),
      'UNAUTHORIZED'
    );
    assert.deepEqual(await readPreferences(), before);

    const home = { user: { ...admin, accessTenantId: MK_TENANT_ID } };
    assert.equal(await savePreferredLocale(authority(MK_TENANT_ID), home, 'mk'), 'saved');
    const saved = [...before.filter(row => row.id !== admin.id), { id: admin.id, locale: 'mk' }];
    const byId = (rows: typeof saved) => [...rows].sort((x, y) => x.id.localeCompare(y.id));
    assert.deepEqual(await readPreferences(), byId(saved));
    // A second save updates the one row.
    assert.equal(await savePreferredLocale(authority(MK_TENANT_ID), home, 'de'), 'saved');
    assert.deepEqual(
      await readPreferences(),
      byId(saved.map(row => (row.id === admin.id ? { ...row, locale: 'de' } : row)))
    );

    // A principal whose user row is absent gets 'conflict' and writes nothing.
    const absent = 'wp11-absent-user';
    const ghost = { user: { ...admin, id: absent, accessTenantId: MK_TENANT_ID } };
    assert.equal(
      await savePreferredLocale(authority(MK_TENANT_ID, absent), ghost, 'sq'),
      'conflict'
    );
    const ghostRows = await adminDb
      .select({ id: userLocalePreferences.userId })
      .from(userLocalePreferences)
      .where(eq(userLocalePreferences.userId, absent));
    assert.deepEqual(ghostRows, []);

    // The dunning run and the staff member who refuses a cash payment read the value of another
    // user. MK saved 'de' above; under another tenant the row policy hides it and the default answers.
    const [{ resolveRecipientLocale }, { withTenantAuthority }] = await Promise.all([
      import('../../domain-communications/src/recipient-locale'),
      import('../src/tenant-authority-context'),
    ]);
    const staff = { userId: raceUser, role: 'staff', branchId: null, agentId: null };
    for (const scope of [
      { purpose: 'scheduled-work', principal: null },
      { purpose: 'session', principal: staff },
    ] as const) {
      const read = (tenantId: string) =>
        withTenantAuthority(mintTenantAuthority({ tenantId, ...scope }), tx =>
          resolveRecipientLocale(tx, MK_TENANT_ID, mk.userId)
        );
      assert.equal(await read(MK_TENANT_ID), 'de');
      assert.equal(await read(KS_TENANT_ID), 'mk');
    }
  } finally {
    try {
      await adminDb
        .delete(userLocalePreferences)
        .where(inArray(userLocalePreferences.userId, users));
      await adminDb.delete(user).where(inArray(user.id, [raceUser, lockUser]));
    } finally {
      try {
        await revokeTable?.();
      } finally {
        try {
          await revokeColumns?.();
        } finally {
          await session.close();
        }
      }
    }
  }
});
