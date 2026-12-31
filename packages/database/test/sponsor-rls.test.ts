import assert from 'node:assert/strict';
import test from 'node:test';
import {
  privacyOwnerLockPolicies,
  privacyOwnerTenantReadPolicies,
  readPublicPolicies,
} from './privacy-read-policy.fixture';
import {
  insert,
  rejected,
  restricted,
  rollback,
  row,
  TABLES,
  update,
  withFixture,
} from './sponsor-test-fixture';

const sponsorPrivacyReadTables = new Set([
  'sponsors',
  'sponsor_handover_intents',
  'sponsor_roster_entries',
  'sponsor_mail_outbox',
  'sponsor_handover_cancel_attempts',
  'sponsor_handover_charges',
]);

for (const table of TABLES) {
  test(`${table}: access-tenant visibility, denied writes and WITH CHECK`, async t => {
    await withFixture(t, async ({ admin, a, b }) => {
      const policies = await readPublicPolicies(admin, table);
      const tenantPolicy = policies.at(-1);
      assert.deepEqual(policies.slice(0, -1), [
        // 0134 lets the privacy owner lock the own and the confirmable rows of one request, here only.
        ...(table === 'sponsor_roster_entries'
          ? privacyOwnerLockPolicies(table, "(s.own OR (s.action = 'confirm'::text))")
          : []),
        ...(sponsorPrivacyReadTables.has(table) ? privacyOwnerTenantReadPolicies : []),
      ]);
      assert.equal(tenantPolicy?.name, `${table}_tenant_policy`);
      assert.equal(tenantPolicy?.cmd, 'ALL');
      assert.equal(tenantPolicy?.permissive, 'PERMISSIVE');
      assert.deepEqual(tenantPolicy?.roles, ['public']);
      assert.match(tenantPolicy?.qual ?? '', /app\.current_access_tenant_id/);
      assert.equal(tenantPolicy?.with_check, tenantPolicy?.qual);
      await restricted(admin, a, async tx => {
        const visible = await tx`select distinct tenant_id from ${tx(table)}`;
        assert.deepEqual(
          visible.map(r => r.tenant_id),
          [a.tenant]
        );
        const hidden =
          await tx`update ${tx(table)} set id = id where id = ${b[table]} returning id`;
        assert.equal(hidden.length, 0, 'Other-tenant UPDATE cannot reach a row');
        await rejected(
          tx,
          sp => insert(sp, table, row(b, table, true)),
          '42501',
          'row-level security'
        );
        await rollback(tx, sp => insert(sp, table, row(a, table, true)));
        // BEFORE UPDATE guards run before WITH CHECK on immutable tenant_id columns.
        // Do not mislabel their 23514 rejection as an RLS 42501 rejection.
        const guarded = table !== 'sponsors' && table !== 'sponsor_mail_outbox';
        await rejected(
          tx,
          sp => update(sp, table, a[table], { tenant_id: b.tenant }),
          guarded ? '23514' : '42501',
          guarded ? table : 'row-level security'
        );
        const [unchanged] = await tx`select tenant_id from ${tx(table)} where id = ${a[table]}`;
        assert.equal(unchanged?.tenant_id, a.tenant);
      });
      await restricted(admin, b, async tx => {
        const visible = await tx`select distinct tenant_id from ${tx(table)}`;
        assert.deepEqual(
          visible.map(r => r.tenant_id),
          [b.tenant]
        );
      });
      await restricted(admin, a, async tx => {
        await tx`select set_config('app.current_access_tenant_id', '', true)`;
        assert.equal((await tx`select id from ${tx(table)}`).length, 0);
        await rejected(
          tx,
          sp => insert(sp, table, row(a, table, true)),
          '42501',
          'row-level security'
        );
      });
    });
  });
}
