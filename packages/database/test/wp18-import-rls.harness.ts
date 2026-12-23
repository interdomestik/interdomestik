import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type { DisposableClient } from '../src/disposable-client';
import { runtimeRole } from './exchange-rates-restricted.fixture';
import { scratchServerMissing } from './pg/scratch-database';
import { withMigrationOwner } from './runtime-grants-fixture';
import { insert, uid, type Row, type Scope } from './sponsor-seed.test-support';
import { asPrincipal, deciderOf, digest, staffOf } from './wp09-import.fixture';
import { seedImport, submitDirect } from './wp18-import.fixture';

export const receiptTable = 'membership_import_receipts';
export const START_IN_PAST = '2001-01-01T00:00:00Z';
export const denied = { code: '42501' };
export const incomplete = { code: '23514' };

/**
 * Commits a two-row list as the recorder. The second row is first refused to `refusedRole` in the
 * same tenant and actor context, then the identical row is accepted from the recorder.
 */
export function submitPairAfterRefusal(db: DisposableClient, scope: Scope, refusedRole: string) {
  return asPrincipal(db, staffOf(scope), async tx => {
    const pending = await submitDirect(tx, scope, { row_count: 2 });
    const second = {
      ...pending.row,
      id: uid(),
      source_row: 2,
      email_alias_key: digest(uid()),
    };
    await assert.rejects(
      tx.savepoint(async probe => {
        await probe`set local role ${probe(refusedRole)}`;
        await insert(probe, 'membership_import_rows', second);
      }),
      {
        ...denied,
        message: /row-level security policy .*for table "membership_import_rows"/u,
      }
    );
    const [effective] = await tx`select current_user::text as role`;
    assert.equal(effective.role, runtimeRole);
    await insert(tx, 'membership_import_rows', second);
    return pending;
  });
}

async function seedWp18(owner: DisposableClient, db: DisposableClient, url: URL) {
  const a = await seedImport(db);
  const b = await seedImport(db);
  const staff = staffOf(a);
  const admin = deciderOf(a);
  const submit = (patch: Row = {}) => asPrincipal(db, staff, tx => submitDirect(tx, a, patch));
  const { list, row, receipt } = await submit();
  const read = (p: Parameters<typeof asPrincipal>[1]) =>
    asPrincipal(
      db,
      p,
      tx => tx`select id from membership_import_receipts where list_id=${list.id}`
    );
  return { owner, db, url, a, b, staff, admin, submit, list, row, receipt, read };
}

export async function withWp18(
  t: TestContext,
  work: (fixture: Awaited<ReturnType<typeof seedWp18>>) => Promise<void>
) {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withMigrationOwner('late', async (owner, db, url) => work(await seedWp18(owner, db, url)));
}
