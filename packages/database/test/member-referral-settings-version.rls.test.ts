import { overlap } from './pool-proof.fixture';
import assert from 'node:assert/strict';
import test from 'node:test';

import { eq, inArray, sql } from 'drizzle-orm';

import { memberReferralSettings } from '../src/schema';
import { grantTablePrivileges } from './activity-access-rls.support';
import {
  KS_TENANT_ID,
  MK_TENANT_ID,
  openS8RestrictedSession,
} from './s8-claim-restricted-rls.fixture';

overlap('member-referral-settings-version.rls', 2);

const FIRST = {
  enabled: true,
  rewardType: 'fixed' as const,
  fixedRewardCents: 750,
  payoutThresholdCents: 1000,
  currencyCode: 'EUR',
};
// The table requires an amount for each reward, also on rows written past the command.
const STORED = { fixedRewardCents: 100, referredMemberFixedRewardCents: 0 };

// Two administrators may have the same settings open. A save counts only over the version it was
// made from; the row lock and the version decide, on PostgreSQL and under the restricted role.
test('member referral settings are saved only over the version that was read', async t => {
  const session = await openS8RestrictedSession(t, { DB_MAX_CONNECTIONS: '2' });
  if (!session) return;
  const { adminDb } = session;
  const tenants = [KS_TENANT_ID, MK_TENANT_ID];
  const ofTenants = inArray(memberReferralSettings.tenantId, tenants);
  const before = await adminDb.select().from(memberReferralSettings).where(ofTenants);
  let revoke: (() => Promise<void>) | undefined;
  try {
    const [{ readMemberReferralSettingsForSave, saveMemberReferralSettings }, authorities] =
      await Promise.all([
        import('../../domain-referrals/src/member-referrals/settings'),
        import('../src/testing/tenant-authority'),
      ]);
    revoke = await grantTablePrivileges(adminDb, [
      ['select, insert, update', 'member_referral_settings'],
    ]);
    const ks = authorities.mintTestTenantAuthority(KS_TENANT_ID);
    const mk = authorities.mintTestTenantAuthority(MK_TENANT_ID);
    const reset = () => adminDb.delete(memberReferralSettings).where(ofTenants);
    const stored = async (tenantId = KS_TENANT_ID) =>
      adminDb
        .select({
          fixedRewardCents: memberReferralSettings.fixedRewardCents,
          payoutThresholdCents: memberReferralSettings.payoutThresholdCents,
          updatedAt: sql<string>`${memberReferralSettings.updatedAt}::text`,
        })
        .from(memberReferralSettings)
        .where(eq(memberReferralSettings.tenantId, tenantId));
    const read = async (authority = ks) => {
      const result = await readMemberReferralSettingsForSave({ authority });
      assert.ok(result.success);
      return result.data;
    };

    await t.test('the second save from one read is a conflict and changes nothing', async () => {
      await reset();
      assert.equal((await read()).version, '');
      const created = await saveMemberReferralSettings({
        authority: ks,
        observedVersion: '',
        settings: FIRST,
      });
      assert.ok(created.success && created.changed);
      const shared = (await read()).version;
      assert.equal(shared, created.data.version);

      const winner = await saveMemberReferralSettings({
        authority: ks,
        observedVersion: shared,
        settings: { ...FIRST, fixedRewardCents: 900 },
      });
      assert.ok(winner.success && winner.changed);
      assert.ok(winner.data.version > shared);
      const loser = await saveMemberReferralSettings({
        authority: ks,
        observedVersion: shared,
        settings: { ...FIRST, fixedRewardCents: 820 },
      });
      assert.ok(!loser.success && loser.code === 'CONFLICT');
      assert.equal(loser.data.fixedRewardCents, 900);
      assert.equal(loser.data.version, winner.data.version);
      assert.deepEqual(
        (await stored()).map(row => row.fixedRewardCents),
        [900]
      );

      // With the version from the conflict the same person can decide again.
      const again = await saveMemberReferralSettings({
        authority: ks,
        observedVersion: loser.data.version,
        settings: { ...FIRST, fixedRewardCents: 820 },
      });
      assert.ok(again.success && again.changed);
    });

    await t.test('a repeat after a lost answer succeeds without a second write', async () => {
      await reset();
      const request = { authority: ks, observedVersion: '', settings: FIRST };
      const first = await saveMemberReferralSettings(request);
      const [row] = await stored();
      const repeat = await saveMemberReferralSettings(request);
      assert.ok(first.success && first.changed);
      assert.ok(repeat.success && !repeat.changed);
      assert.equal(repeat.data.version, first.data.version);
      assert.deepEqual(await stored(), [row]);
    });

    await t.test('a row that was never dated is saved over the empty version', async () => {
      await reset();
      await adminDb
        .insert(memberReferralSettings)
        .values({ ...STORED, id: 'mrs-undated', tenantId: KS_TENANT_ID });
      assert.equal((await read()).version, '');
      const saved = await saveMemberReferralSettings({
        authority: ks,
        observedVersion: '',
        settings: FIRST,
      });
      assert.ok(saved.success && saved.changed && saved.data.version !== '');
    });

    await t.test('one tenant never sees or changes the other tenant’s settings', async () => {
      await reset();
      await saveMemberReferralSettings({ authority: ks, observedVersion: '', settings: FIRST });
      assert.equal((await read(mk)).version, '');
      const other = await saveMemberReferralSettings({
        authority: mk,
        observedVersion: '',
        settings: { ...FIRST, fixedRewardCents: 300 },
      });
      assert.ok(other.success && other.changed);
      assert.equal((await stored())[0]?.fixedRewardCents, 750);
      assert.equal((await stored(MK_TENANT_ID))[0]?.fixedRewardCents, 300);
    });

    await t.test(
      'two first saves held at the same key leave one row and one conflict',
      async () => {
        await reset();
        const save = (cents: number) =>
          saveMemberReferralSettings({
            authority: ks,
            observedVersion: '',
            settings: { ...FIRST, fixedRewardCents: cents },
          });
        let raced: Promise<Awaited<ReturnType<typeof save>>[]> | undefined;
        await assert.rejects(
          adminDb.transaction(async tx => {
            await tx
              .insert(memberReferralSettings)
              .values({ ...STORED, id: 'mrs-held', tenantId: KS_TENANT_ID });
            raced = Promise.all([save(111), save(222)]);
            const deadline = Date.now() + 10_000;
            for (;;) {
              const [waiting] = await tx.execute<{ count: number }>(sql`
              select count(*)::int as count from pg_locks
              where locktype = 'transactionid' and not granted
                and transactionid::text = (txid_current() % 4294967296)::text`);
              if ((waiting?.count ?? 0) >= 2) break;
              assert.ok(Date.now() < deadline, 'expected both saves waiting on the held key');
              await new Promise(resolve => setTimeout(resolve, 25));
            }
            throw new Error('release the held key');
          }),
          /release the held key/
        );
        const results = await raced!;
        const saved = results.filter(result => result.success);
        const refused = results.filter(result => !result.success && result.code === 'CONFLICT');
        assert.equal(saved.length, 1);
        assert.equal(refused.length, 1);
        const rows = await stored();
        assert.equal(rows.length, 1);
        assert.ok(saved[0]?.success);
        assert.equal(rows[0]?.fixedRewardCents, saved[0].data.fixedRewardCents);
      }
    );
  } finally {
    try {
      await adminDb.delete(memberReferralSettings).where(ofTenants);
      if (before.length > 0) await adminDb.insert(memberReferralSettings).values(before);
    } finally {
      try {
        await revoke?.();
      } finally {
        await session.close();
      }
    }
  }
});
