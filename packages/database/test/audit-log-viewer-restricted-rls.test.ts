import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertRestrictedPosture,
  openActivitySession,
  withCleanup,
} from './activity-access-rls.support';
import { auditViewerFixture } from './audit-log-viewer-restricted-rls.support';
import { KS_TENANT_ID, MK_TENANT_ID } from './s8-claim-restricted-rls.fixture';

// The read-only admin audit viewer (`listTenantAuditLog`, with its user and branches joins and the
// distinct-action query) executed under the restricted runtime role and a minted tenant authority.
// One session serves every subtest: a second session would read pools the first close() ended.

const ITEM_KEYS = [
  'action',
  'actorId',
  'actorName',
  'actorRole',
  'branchId',
  'branchName',
  'createdAt',
  'entityId',
  'entityType',
  'id',
];

test(
  'the audit viewer reads one tenant only under the restricted role',
  { timeout: 60_000 },
  async t => {
    const session = await openActivitySession(t);
    if (!session) return;
    const viewer = auditViewerFixture(session);
    const { ids, action, seeds, auditId, nameOf, secret } = viewer;

    await withCleanup(
      t,
      async () => {
        await viewer.seed();

        const [{ withTenantAuthority }, { mintTestTenantAuthority }, { listTenantAuditLog }] =
          await Promise.all([
            import('../src/tenant-authority-context'),
            import('../src/testing/tenant-authority'),
            import('../../../apps/web/src/features/admin/audit-log/server/list-audit-log'),
          ]);
        const ksAuthority = mintTestTenantAuthority(KS_TENANT_ID, {
          userId: ids.actorKs,
          role: 'admin',
        });
        const mkAuthority = mintTestTenantAuthority(MK_TENANT_ID, {
          userId: ids.actorMk,
          role: 'admin',
        });
        type Query = Parameters<typeof listTenantAuditLog>[1];
        const list = (authority: typeof ksAuthority, query: Query) =>
          withTenantAuthority(authority, tx => listTenantAuditLog(tx, query));
        const listed = async (authority: typeof ksAuthority, query: Query) =>
          (await list(authority, query)).items.map(item => nameOf(item.id));
        const mine = (...keys: string[]) => keys;

        await assertRestrictedPosture(ksAuthority, ['audit_log']);

        await t.test('reads: another tenant never appears, whatever the filter names', async () => {
          const ksAll = await list(ksAuthority, { limit: 50 });
          const mkAll = await list(mkAuthority, { limit: 50 });
          const ksIds = new Set(ksAll.items.map(item => item.id));
          const mkIds = new Set(mkAll.items.map(item => item.id));
          // Presence is proved by the filtered reads below; a shared database may push seeded rows
          // off a full unfiltered page, so only absence is asserted here.
          for (const seed of seeds) {
            const otherTenantIds = seed.tenantId === KS_TENANT_ID ? mkIds : ksIds;
            assert.equal(
              otherTenantIds.has(auditId(seed.name)),
              false,
              `${seed.name} leaked into the other tenant`
            );
          }
          // The same action name exists in both tenants: each tenant sees only its own rows.
          assert.deepEqual(
            await listed(ksAuthority, { limit: 50, action: action.a }),
            mine('k5', 'k2', 'k1', 'k6')
          );
          assert.deepEqual(await listed(mkAuthority, { limit: 50, action: action.a }), mine('m2'));
          assert.deepEqual(await listed(ksAuthority, { limit: 50, action: action.mk }), []);
          assert.deepEqual(await listed(mkAuthority, { limit: 50, action: action.mk }), mine('m1'));
        });

        await t.test('the action list holds the own tenant actions only', async () => {
          const ks = (await list(ksAuthority, { limit: 1 })).actions;
          const mk = (await list(mkAuthority, { limit: 1 })).actions;
          for (const own of [action.a, action.b, action.dst]) assert.ok(ks.includes(own), own);
          assert.ok(!ks.includes(action.mk), 'tenant B action in the tenant A list');
          assert.ok(mk.includes(action.mk));
          assert.ok(mk.includes(action.a));
          for (const foreign of [action.b, action.dst]) {
            assert.ok(!mk.includes(foreign), `tenant A action ${foreign} in the tenant B list`);
          }
        });

        await t.test('joined actor and branch data of another tenant never appear', async () => {
          const rows = (await list(ksAuthority, { limit: 50, action: action.b })).items;
          assert.deepEqual(
            rows.map(row => nameOf(row.id)),
            mine('k4', 'k3')
          );
          const [crossActor, own] = rows;
          // The row is tenant A's, but its actor is tenant B's: no name, no branch, only the id.
          assert.equal(crossActor?.actorId, ids.actorMk);
          assert.equal(crossActor?.actorName, null);
          assert.equal(crossActor?.branchId, null);
          assert.equal(crossActor?.branchName, null);
          assert.equal(own?.actorName, 'Actor KS');
          assert.equal(own?.branchId, ids.branchKs);
          assert.equal(own?.branchName, `Branch ${KS_TENANT_ID}`);
          // A tenant A actor assigned to a tenant B branch keeps the name and loses the branch.
          const aRows = (await list(ksAuthority, { limit: 50, action: action.a })).items;
          const foreignBranch = aRows.find(row => nameOf(row.id) === 'k5');
          assert.equal(foreignBranch?.actorName, 'Actor KS foreign branch');
          assert.equal(foreignBranch?.branchId, null);
          assert.equal(foreignBranch?.branchName, null);
          // Tenant B reading its own rows sees its own actor and branch.
          const [mkRow] = (await list(mkAuthority, { limit: 50, action: action.mk })).items;
          assert.equal(mkRow?.actorName, 'Actor MK');
          assert.equal(mkRow?.branchName, `Branch ${MK_TENANT_ID}`);
          const ksText = JSON.stringify(await list(ksAuthority, { limit: 50, action: action.b }));
          assert.ok(!ksText.includes('Actor MK'), 'tenant B actor name in a tenant A page');
          assert.ok(
            !ksText.includes(`Branch ${MK_TENANT_ID}`),
            'tenant B branch in a tenant A page'
          );
        });

        await t.test('the metadata column is never selected', async () => {
          for (const authority of [ksAuthority, mkAuthority]) {
            const page = await list(authority, { limit: 50 });
            assert.ok(page.items.length > 0);
            for (const item of page.items) {
              assert.deepEqual(Object.keys(item).sort(), ITEM_KEYS);
            }
            assert.ok(!JSON.stringify(page).includes(secret), 'metadata content in a page');
          }
        });

        await t.test(
          'pagination follows the cursor, and a row without a timestamp is last',
          async () => {
            const first = await list(ksAuthority, { limit: 2, action: action.a });
            assert.deepEqual(
              first.items.map(item => nameOf(item.id)),
              mine('k5', 'k2')
            );
            assert.ok(first.cursor);
            const second = await list(ksAuthority, {
              limit: 2,
              action: action.a,
              cursor: first.cursor,
            });
            assert.deepEqual(
              second.items.map(item => nameOf(item.id)),
              mine('k1', 'k6')
            );
            assert.equal(second.cursor, null);
            assert.equal(second.items[1]?.createdAt, null);
          }
        );

        await t.test('the day filters are inclusive local days', async () => {
          const day = (from?: string, to?: string) =>
            listed(ksAuthority, { limit: 50, action: action.a, from, to });
          assert.deepEqual(await day('2026-12-02', '2026-12-02'), mine('k2'));
          assert.deepEqual(await day('2026-12-02', '2026-12-05'), mine('k5', 'k2'));
          assert.deepEqual(await day('2026-12-03'), mine('k5'));
          assert.deepEqual(await day(undefined, '2026-12-01'), mine('k1', 'k6'));
        });

        await t.test(
          'the to-day bound is the next local midnight on the daylight saving days',
          async () => {
            const day = (from: string, to: string) =>
              listed(ksAuthority, { limit: 50, action: action.dst, from, to });
            // 2026-03-29 is 23 hours long: its next midnight is 22:00 UTC, not 23:00.
            assert.deepEqual(await day('2026-03-29', '2026-03-29'), mine('dstSpringIn'));
            assert.deepEqual(await day('2026-03-30', '2026-03-30'), mine('dstSpringOut'));
            // 2026-10-25 is 25 hours long: its next midnight is 23:00 UTC, not 22:00.
            assert.deepEqual(await day('2026-10-25', '2026-10-25'), mine('dstAutumnIn'));
            assert.deepEqual(await day('2026-10-26', '2026-10-26'), mine('dstAutumnOut'));
          }
        );
      },
      () => viewer.cleanups
    );
  }
);
