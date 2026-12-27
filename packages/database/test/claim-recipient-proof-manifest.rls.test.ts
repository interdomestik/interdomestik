import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test, { type TestContext } from 'node:test';

import {
  createBases,
  documentInput,
  foreignTenant,
  foreignActor,
  homeActor,
  insertClaim,
  insertDocument,
  insertEntry,
  outboundInput,
  restricted,
  revoke,
  seedActors,
  withRegisterDb,
  withRuntime,
  type Connection,
} from './claim-correspondence.fixture';
import {
  badDocument,
  badEvent,
  conflict,
  dispatch,
  fixture,
  hour,
  mark,
  reserve,
  staff,
} from './claim-recipient-proof-sql.fixture';
import { migrateJournalThrough } from './journal-prefix.support';
import { scratchServerMissing, withScratchDatabase } from './pg/scratch-database';

async function proveManifest(t: TestContext, connections: Connection) {
  const { admin, runtime } = connections;
  const { claim, bases } = await fixture(connections);
  const good = await restricted(runtime, tx => insertDocument(tx, documentInput(claim)));
  const uploadedAt = await mark(admin, good.id);
  await admin`select pg_sleep(0.01)`;
  const late = await restricted(runtime, tx => insertDocument(tx, documentInput(claim)));
  const after = await mark(admin, late.id);
  const other = await insertClaim(admin, { tenant: foreignTenant });
  const foreign = await admin.begin(tx => insertDocument(tx, documentInput(other)));
  const missing = documentInput(claim);

  await t.test('exact upload time is allowed, with a frozen copy of each linked file', async () => {
    const entry = { ...outboundInput(claim, bases, 1), occurred_at: uploadedAt };
    await restricted(runtime, async tx => {
      await staff(tx);
      await dispatch(tx, entry, [good]);
    });
    const files = await restricted(runtime, async tx => {
      await staff(tx);
      return tx`select document_id, uploaded_at = ${uploadedAt}::timestamptz as same_upload_time
        from claim_correspondence_dispatch_files
        where correspondence_id = ${entry.id}`;
    });
    assert.deepEqual([...files], [{ document_id: good.id, same_upload_time: true }]);
  });

  await t.test(
    '09:00 sends A, 10:00 uploads same-name B, 11:00 records 09:00 using B',
    async () => {
      // Use real database clock stamps, with the same event ordering as the incident.
      assert.equal(good.name, late.name);
      const beforeLate = new Date(Date.parse(after) - 1000).toISOString();
      const entry = { ...outboundInput(claim, bases, 1), occurred_at: beforeLate };
      await assert.rejects(
        restricted(runtime, async tx => {
          await staff(tx);
          await dispatch(tx, entry, [late]);
        }),
        badDocument
      );
      assert.equal(
        (await admin`select from claim_correspondence where id = ${entry.id}`).length,
        0
      );
    }
  );

  await t.test(
    'one bad file, foreign file, missing file or omitted link rolls back the entire dispatch',
    async () => {
      for (const [documents, time, expected] of [
        [[good, late], uploadedAt, badDocument],
        [[foreign], after, badDocument],
        [[missing], after, badDocument],
        [[], after, conflict],
      ] as const) {
        const entry = { ...outboundInput(claim, bases, documents.length || 1), occurred_at: time };
        await assert.rejects(
          restricted(runtime, async tx => {
            await staff(tx);
            await dispatch(tx, entry, documents);
          }),
          expected
        );
        for (const table of [
          'claim_correspondence',
          'claim_correspondence_dispatch_proofs',
          'claim_correspondence_dispatch_files',
        ]) {
          const id = table === 'claim_correspondence' ? 'id' : 'correspondence_id';
          const rows = await admin`select from ${admin(table)} where ${admin(id)} = ${entry.id}`;
          assert.equal(rows.length, 0, table);
        }
      }
    }
  );

  await t.test(
    'a legacy row touched by a follow-up edit in this transaction cannot gain proof',
    async () => {
      const old = outboundInput(claim, bases);
      await restricted(runtime, tx => insertEntry(tx, old));
      await assert.rejects(
        restricted(runtime, async tx => {
          await staff(tx);
          await tx`update claim_correspondence set follow_up_at = ${hour(12)} where id = ${old.id}`;
          const [edited] = await tx`select xmin = pg_current_xact_id()::xid as fresh
        from claim_correspondence where id = ${old.id}`;
          assert.equal(edited.fresh, true);
          await reserve(tx, old);
        }),
        conflict
      );
    }
  );

  await t.test(
    'upload D 08:00, delete, new D under the same id 10:00 cannot carry a 09:00 proof',
    async () => {
      const d = await restricted(runtime, tx => insertDocument(tx, documentInput(claim)));
      const originalTime = await mark(admin, d.id);
      await admin`delete from claim_documents where id = ${d.id}`;
      await admin`select pg_sleep(0.01)`;
      const replacement = await restricted(runtime, tx =>
        insertDocument(tx, documentInput(claim, d.id))
      );
      assert.ok(Date.parse(await mark(admin, d.id)) > Date.parse(originalTime));
      const entry = { ...outboundInput(claim, bases, 1), occurred_at: originalTime };
      await assert.rejects(
        restricted(runtime, async tx => {
          await staff(tx);
          await dispatch(tx, entry, [replacement]);
        }),
        badDocument
      );
      assert.equal(
        (await admin`select from claim_correspondence where id = ${entry.id}`).length,
        0
      );
    }
  );

  await t.test(
    'revocation after the outbound insert refuses the entire proof transaction',
    async () => {
      const { claim: currentClaim, bases: currentBases } = await fixture(connections);
      const entry = outboundInput(currentClaim, currentBases);
      await assert.rejects(
        restricted(runtime, async tx => {
          await staff(tx);
          await dispatch(tx, entry);
          await revoke(tx, currentBases.representation, hour(11));
        }),
        { code: 'P1202' }
      );
      assert.equal(
        (await admin`select from claim_correspondence where id = ${entry.id}`).length,
        0
      );
    }
  );

  await t.test('the database replaces injected recorder identity and initial state', async () => {
    const entry = outboundInput(claim, bases);
    const mismatchedScope = restricted(
      runtime,
      async tx => {
        await staff(tx);
        await reserve(tx, entry);
      },
      { access: foreignTenant }
    );
    await assert.rejects(mismatchedScope, { code: 'P1206' });
    const [clock] =
      await admin`select date_trunc('milliseconds', clock_timestamp())::text as started_at`;
    await restricted(runtime, async tx => {
      await staff(tx);
      await tx`insert into claim_correspondence_dispatch_proofs
        (tenant_id, claim_id, correspondence_id, destination, address_source, source_reference,
          recorded_by, recorded_at, active_delivered_id, active_acknowledged_id, version)
        values (${entry.tenant_id}, ${entry.claim_id}, ${entry.id}, 'recipient@example.test',
          'official_register', 'Directory', ${foreignActor}, ${hour(8)}, ${entry.id}, ${entry.id}, 99)`;
      await insertEntry(tx, entry);
    });
    const [row] =
      await admin`select recorded_by, active_delivered_id, active_acknowledged_id, version,
        recorded_at between ${clock.started_at}::timestamptz and clock_timestamp() as used_db_clock
      from claim_correspondence_dispatch_proofs where correspondence_id = ${entry.id}`;
    assert.equal(row.recorded_by, homeActor);
    assert.equal(row.used_db_clock, true);
    assert.equal(row.active_delivered_id, null);
    assert.equal(row.active_acknowledged_id, null);
    assert.equal(row.version, 0);
  });

  await t.test('the register grace period does not admit a future proof event', async () => {
    const entry = {
      ...outboundInput(claim, bases),
      occurred_at: new Date(Date.now() + 60000).toISOString(),
    };
    await assert.rejects(
      restricted(runtime, async tx => {
        await staff(tx);
        await dispatch(tx, entry);
      }),
      badEvent
    );
  });
}

test('WP-12 upload from before 0132 never acquires a proof time', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  const journal = fileURLToPath(new URL('../drizzle/', import.meta.url));
  await withScratchDatabase('wp12_before_proof', async admin => {
    await migrateJournalThrough(admin, journal, '0131_wp13c_privacy_read_rights');
    await seedActors(admin);
    const claim = await insertClaim(admin);
    const legacy = await insertDocument(admin, documentInput(claim));
    const bases = await createBases(admin, claim, legacy);
    await migrateJournalThrough(admin, journal, '0132_wp12_recipient_proof');
    await withRuntime(
      admin,
      async ({ runtime }) => {
        const entry = { ...outboundInput(claim, bases, 1), occurred_at: hour(9) };
        await assert.rejects(
          restricted(runtime, async tx => {
            await staff(tx);
            await dispatch(tx, entry, [legacy]);
          }),
          badDocument
        );
        assert.equal(
          (await admin`select from claim_correspondence where id = ${entry.id}`).length,
          0
        );
      },
      1,
      true
    );
  });
});

test('WP-12 the exact proof manifest under the provisioned restricted role', async t => {
  await withRegisterDb(
    t,
    async connections => {
      await proveManifest(t, connections);
      const { admin, runtime } = connections;
      const { claim, bases } = await fixture(connections);
      const zones = ['UTC', 'Europe/Skopje', 'America/New_York'];
      for (const writerZone of zones) {
        const document = await restricted(runtime, async tx => {
          await staff(tx);
          await tx`select set_config('TimeZone', ${writerZone}, true)`;
          return insertDocument(tx, documentInput(claim));
        });
        const time = await mark(admin, document.id);
        const entry = { ...outboundInput(claim, bases, 1), occurred_at: time };
        await restricted(runtime, async tx => {
          await staff(tx);
          await tx`select set_config('TimeZone', ${writerZone}, true)`;
          await dispatch(tx, entry, [document]);
        });
        for (const readerZone of zones) {
          await restricted(runtime, async tx => {
            await staff(tx);
            await tx`select set_config('TimeZone', ${readerZone}, true)`;
            const [file] = await tx`
              select document_id, uploaded_at = ${time}::timestamptz as same_upload_time
              from claim_correspondence_dispatch_files where correspondence_id = ${entry.id}`;
            assert.deepEqual(
              file,
              { document_id: document.id, same_upload_time: true },
              writerZone + ' → ' + readerZone
            );
          });
        }
      }
    },
    1,
    true
  );
});
