import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  documentInput,
  earlier,
  grantInput,
  insertClaim,
  insertDocument,
  insertGrant,
  revoke,
  seedActors,
  unique,
} from './claim-correspondence.fixture';
import { migrateJournalThrough } from './journal-prefix.support';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';

const migrations = fileURLToPath(new URL('../drizzle', import.meta.url));
const indexName = 'claim_authorities_claim_kind_uq';
const kindIndex = unique(indexName);

test('0123 replaces the full kind index with a partial one over existing authority rows', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withScratchDatabase('regrant_0123', async admin => {
    await migrateJournalThrough(admin, migrations, '0122_office_vehicle_transition_evidence');
    await seedActors(admin);
    const claim = await insertClaim(admin);
    const other = await insertClaim(admin);
    const doc = await insertDocument(admin, documentInput(claim));
    const otherDoc = await insertDocument(admin, documentInput(other));
    // History before the change: one explicitly revoked, one expired but never revoked, one active.
    const revoked = await insertGrant(admin, grantInput(claim, doc));
    await revoke(admin, revoked, earlier);
    const expired = await insertGrant(admin, {
      ...grantInput(claim, doc, 'power_of_attorney'),
      expires_at: '2020-06-01T00:00:00.000Z',
    });
    await insertGrant(admin, grantInput(claim, doc, 'consent_or_lawful_basis'));
    const before =
      await admin`select id, revoked_at, expires_at from claim_authorities order by id`;
    assert.equal(before.length, 3);

    const definition = async () =>
      (
        await admin<{ def: string; unique: boolean }[]>`
          select pg_get_indexdef(i.indexrelid) as def, i.indisunique as unique
          from pg_index i join pg_class c on c.oid = i.indexrelid
          where c.relname = ${indexName}`
      )[0];
    assert.doesNotMatch((await definition()).def, /WHERE/u);
    await assert.rejects(insertGrant(admin, grantInput(claim, doc)), kindIndex);

    await migrateJournal(admin, migrations);

    await t.test('keeps every existing row and only changes the index predicate', async () => {
      const after =
        await admin`select id, revoked_at, expires_at from claim_authorities order by id`;
      assert.deepEqual(
        after.map(row => ({ ...row })),
        before.map(row => ({ ...row }))
      );
      const index = await definition();
      assert.equal(index.unique, true);
      assert.match(index.def, /\(tenant_id, claim_id, kind\) WHERE \(revoked_at IS NULL\)/u);
      const correlation = await admin`select 1 from pg_indexes
        where indexname = 'claim_authorities_correlation_uq'`;
      assert.equal(correlation.length, 1);
    });

    await t.test(
      'admits a NEW row after an explicit revocation and keeps the history',
      async () => {
        const next = await insertGrant(admin, grantInput(claim, doc));
        assert.notEqual(next.id, revoked.id);
        const rows = await admin<{ id: string; revoked_at: Date | null }[]>`
        select id, revoked_at from claim_authorities where claim_id = ${claim.id} and kind = ${next.kind}`;
        assert.equal(rows.length, 2);
        assert.ok(rows.find(row => row.id === revoked.id)?.revoked_at);
        assert.equal(rows.find(row => row.id === next.id)?.revoked_at, null);
      }
    );

    await t.test('refuses a second unrevoked row of the same tenant, case and kind', async () => {
      await assert.rejects(insertGrant(admin, grantInput(claim, doc)), kindIndex);
      await assert.rejects(
        insertGrant(admin, grantInput(claim, doc, 'consent_or_lawful_basis')),
        kindIndex
      );
    });

    await t.test(
      'expiry alone does not release the slot; an explicit revocation does',
      async () => {
        await assert.rejects(
          insertGrant(admin, grantInput(claim, doc, 'power_of_attorney')),
          kindIndex
        );
        await revoke(admin, expired);
        const replacement = await insertGrant(admin, grantInput(claim, doc, 'power_of_attorney'));
        assert.notEqual(replacement.id, expired.id);
        await assert.rejects(
          insertGrant(admin, grantInput(claim, doc, 'power_of_attorney')),
          kindIndex
        );
      }
    );

    await t.test('never reactivates a revoked row and keeps correlation ids unique', async () => {
      await assert.rejects(
        admin`update claim_authorities set revoked_at = null, revoked_by_user_id = null
          where id = ${revoked.id}`,
        { code: 'P1205' }
      );
      const [{ revoked_at: stillRevoked }] = await admin<{ revoked_at: Date | null }[]>`
        select revoked_at from claim_authorities where id = ${revoked.id}`;
      assert.ok(stillRevoked);
      await assert.rejects(
        insertGrant(admin, {
          ...grantInput(claim, doc, 'consent_or_lawful_basis'),
          correlation_id: revoked.correlation_id,
        }),
        unique('claim_authorities_correlation_uq')
      );
    });

    await t.test('keeps separate cases independent', async () => {
      await insertGrant(admin, grantInput(other, otherDoc));
    });

    await t.test('cannot restore the old full index once replacement history exists', async () => {
      await assert.rejects(
        admin.unsafe(
          'create unique index claim_authorities_full_probe on claim_authorities (tenant_id, claim_id, kind)'
        ),
        { code: '23505' }
      );
    });
  });
});
