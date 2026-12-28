import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  assignedPath,
  documentInput,
  insertClaim,
  insertDocument,
  restricted,
  seedActors,
  withRuntime,
  type Case,
  type Connection,
} from './claim-correspondence.fixture';
import {
  migrateJournal,
  scratchServerMissing,
  withScratchDatabase,
  type ScratchClient,
} from './pg/scratch-database';

const migrations = fileURLToPath(new URL('../drizzle', import.meta.url));
// Resolved from the journal so the migration stays renumberable.
const registerTagSuffix = '_wp12_claim_correspondence';

const randomPath = () => randomBytes(3_000).toString('base64url');
const nearLimitId = () => `d${randomPath().slice(0, 2_649)}`;

test('WP-12 journal cutover preserves legacy cases and closes intake', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withScratchDatabase('wp12_legacy', async admin => {
    const legacy = await proveJournal(t, admin);
    await withRuntime(admin, async connections => {
      await proveIntake(t, connections, legacy);
      await t.test('0132 stamps the upload in every writer and reader time zone pairing', () =>
        proveUploadClock(connections, legacy.retail)
      );
    });
  });
});

const zones = ['UTC', 'Europe/Skopje', 'America/New_York'] as const;

async function proveUploadClock({ admin, runtime }: Connection, claim: Case) {
  for (const writerZone of zones) {
    const document = documentInput(claim);
    const clocks = await restricted(runtime, async tx => {
      await tx`select set_config('TimeZone', ${writerZone}, true)`;
      const [start] = await tx<{ instant: string }[]>`
        select date_trunc('milliseconds', clock_timestamp())::text as instant`;
      await tx`insert into claim_documents ${tx({ ...document, created_at: '2020-12-27 05:00:00' })}`;
      const [end] = await tx<{ instant: string }[]>`select clock_timestamp()::text as instant`;
      return { start: Date.parse(start.instant), end: Date.parse(end.instant) };
    });
    const [expected] = await admin<{ uploaded_at: string; zoned: boolean }[]>`
      select uploaded_at::text, pg_typeof(uploaded_at) = 'timestamptz'::regtype as zoned
      from claim_document_upload_times where document_id = ${document.id}`;
    assert.equal(expected.zoned, true);
    const stamp = Date.parse(expected.uploaded_at);
    assert.ok(stamp >= clocks.start && stamp <= clocks.end, `${writerZone}: database clock window`);
    for (const readerZone of zones) {
      await admin.begin(async tx => {
        await tx`select set_config('TimeZone', ${readerZone}, true)`;
        const [row] = await tx<{ uploaded_at: string }[]>`
          select uploaded_at::text from claim_document_upload_times where document_id = ${document.id}`;
        assert.equal(Date.parse(row.uploaded_at), stamp, `${writerZone} → ${readerZone}`);
      });
    }
    await assert.rejects(
      admin`update claim_document_upload_times set uploaded_at = uploaded_at - interval '1 second'
        where document_id = ${document.id}`,
      { code: 'P1205' }
    );
    await assert.rejects(
      admin`delete from claim_document_upload_times where document_id = ${document.id}`,
      { code: 'P1205' }
    );
    await assert.rejects(
      restricted(
        runtime,
        tx => tx`insert into claim_document_upload_times
        values (${document.tenant_id}, ${document.id}, '2020-12-27T05:00:00-05:00')`
      ),
      { code: '42501' }
    );
  }
}

function journalThrough(t: TestContext, stop: 'prior' | 'register' | 'before-inbound') {
  const journal = JSON.parse(readFileSync(join(migrations, 'meta/_journal.json'), 'utf8'));
  const register = journal.entries.findIndex((entry: { tag: string }) =>
    entry.tag.endsWith(registerTagSuffix)
  );
  assert.ok(register > 0, 'the WP-12 register migration follows an earlier journal entry');
  const inbound = journal.entries.findIndex((entry: { tag: string }) =>
    entry.tag.endsWith('_wp12_1_inbound_documents')
  );
  assert.ok(inbound > register, 'the pilot migration follows the case register');
  const registerIndex = stop === 'register' ? register : register - 1;
  const index = stop === 'before-inbound' ? inbound - 1 : registerIndex;
  const entries: { tag: string }[] = journal.entries.slice(0, index + 1);
  const dir = mkdtempSync(join(tmpdir(), 'wp12-journal-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'meta'));
  writeFileSync(join(dir, 'meta/_journal.json'), JSON.stringify({ ...journal, entries }));
  for (const { tag } of entries)
    copyFileSync(join(migrations, `${tag}.sql`), join(dir, `${tag}.sql`));
  return dir;
}

async function proveInboundOccupancy(
  admin: ScratchClient,
  claim: Awaited<ReturnType<typeof insertClaim>>
) {
  const reservedId = 'wp12-inbound-' + 'a'.repeat(32);
  const checkOccupancy = () =>
    assert.rejects(migrateJournal(admin, migrations), (error: unknown) => {
      assert.ok(error instanceof Error);
      const driver = error.cause ?? error;
      assert.ok(driver instanceof Error && 'code' in driver);
      assert.equal(driver.code, 'P0001');
      assert.equal(driver.message, 'WP-12.1 document namespace is already occupied');
      return true;
    });
  const reservedPath = assignedPath(claim, reservedId);
  const ordinary = documentInput(claim, randomUUID(), reservedPath);
  await insertDocument(admin, ordinary);
  await checkOccupancy();
  await admin`delete from claim_documents where id = ${ordinary.id}`;

  const polymorphicId = randomUUID();
  await admin`insert into documents (id, tenant_id, entity_type, entity_id, file_name, mime_type, file_size, storage_path, uploaded_by, deleted_at)
    values (${polymorphicId}, ${claim.tenant}, 'claim', ${claim.id}, 'Fixture PDF', 'application/pdf', 120, ${reservedPath}, ${claim.user}, now())`;
  await checkOccupancy();
  await admin`delete from documents where id = ${polymorphicId}`;
}

async function proveJournal(t: TestContext, admin: ScratchClient) {
  await migrateJournal(admin, journalThrough(t, 'prior'));
  const [claimKey] = await admin`
    select pg_get_indexdef(to_regclass('public.claim_tenant_id_id_uq')) as definition`;
  assert.equal(
    claimKey?.definition,
    'CREATE UNIQUE INDEX claim_tenant_id_id_uq ON public.claim USING btree (tenant_id, id)',
    'the composite claim key is available before the WP-12 foreign keys are installed'
  );
  await seedActors(admin);
  const retail = await insertClaim(admin, { id: 'l1', category: 'retail' });
  const injury = await insertClaim(admin, {
    id: 'l2',
    category: 'Personal Injury',
    lifecycle: 'resolved',
  });
  const draft = await insertClaim(admin, { id: 'l3', category: 'other', lifecycle: 'draft' });
  const closedDrafts = [];
  for (const category of ['injury', 'invalidity', 'Personal Injury']) {
    closedDrafts.push(await insertClaim(admin, { category, lifecycle: 'draft' }));
  }
  const ids = [retail.id, injury.id, draft.id, ...closedDrafts.map(claim => claim.id)];
  const documents = [
    documentInput(retail),
    documentInput(retail, undefined, randomPath()),
    documentInput(injury, nearLimitId()),
  ];
  const duplicateLegacyPath = documentInput(injury, undefined, documents[0].file_path);
  for (const document of [...documents, duplicateLegacyPath]) {
    await admin`insert into claim_documents ${admin(document)}`;
  }
  assert.ok(documents[1].file_path.length > 3_000);
  assert.equal(documents[2].id.length, 2_650);
  const documentIds = [...documents, duplicateLegacyPath].map(document => document.id);
  // Row values and row versions (xmin): the migration performs no DML on an existing table.
  const snapshot = async () => ({
    claims: [
      ...(await admin`select xmin::text as version, to_jsonb(c) as row
        from claim c where id in ${admin(ids)} order by id`),
    ],
    documents: [
      ...(await admin`select xmin::text as version, to_jsonb(d) as row
        from claim_documents d where id in ${admin(documentIds)} order by id`),
    ],
  });
  const before = await snapshot();
  assert.equal(before.claims.length, ids.length);
  assert.equal(before.documents.length, documentIds.length);

  await migrateJournal(admin, journalThrough(t, 'register'));
  assert.deepEqual(
    await snapshot(),
    before,
    'the migration leaves legacy claims and documents untouched'
  );
  await migrateJournal(admin, journalThrough(t, 'before-inbound'));
  await proveInboundOccupancy(admin, retail);
  await migrateJournal(admin, migrations);
  assert.deepEqual(await snapshot(), before, '0132 leaves existing uploads and rows untouched');
  assert.deepEqual([...(await admin`select document_id from claim_document_upload_times`)], []);
  const [privacy] = await admin`select count(*)::int as roles,
    count(*) filter (where has_any_column_privilege(oid, 'public.claim_document_upload_times', 'SELECT'))::int as readers
    from pg_roles
    where rolname in ('interdomestik_privacy_owner', 'interdomestik_privacy_lookup',
      'interdomestik_privacy_operator', 'interdomestik_privacy_approver')`;
  assert.deepEqual(privacy, { roles: 4, readers: 0 });
  assert.deepEqual([...(await admin`select * from public.privacy_map_gaps()`)], []);
  const [pilot] = await admin`select count(*)::int as count from claim_inbound_pilot_cases`;
  assert.equal(pilot.count, 0);
  return { retail, injury, draft, closedDrafts };
}

async function proveIntake(
  t: TestContext,
  { runtime }: Connection,
  { retail, injury, draft, closedDrafts }: Awaited<ReturnType<typeof proveJournal>>
) {
  await t.test(
    'direct intake rejects every closed or free-text category and preserves existing cases',
    async () => {
      for (const category of ['injury', 'invalidity', 'Personal Injury']) {
        for (const lifecycle of ['draft', 'submitted'] as const) {
          await assert.rejects(
            restricted(runtime, tx => insertClaim(tx, { category, lifecycle })),
            { code: 'P1204', message: 'The claim category is closed for intake' }
          );
        }
        await assert.rejects(
          restricted(runtime, async tx => {
            await tx`update claim set category = ${category} where id = ${retail.id}`;
          }),
          { code: 'P1204', message: 'The claim category is closed for intake' }
        );
      }
      await restricted(runtime, async tx => {
        const [changed] = await tx`
        update claim set case_lifecycle_state = 'verification' where id = ${retail.id} returning category`;
        assert.equal(changed.category, 'retail');
        const [updated] = await tx`
        update claim set title = 'Legacy case title edited' where id = ${injury.id} returning category, title`;
        assert.deepEqual(updated, {
          category: 'Personal Injury',
          title: 'Legacy case title edited',
        });
      });
      for (const claim of [draft, ...closedDrafts]) {
        await assert.rejects(
          restricted(runtime, async tx => {
            await tx`update claim set case_lifecycle_state = 'submitted' where id = ${claim.id}`;
          }),
          { code: 'P1204', message: 'The claim category is closed for intake' }
        );
      }
      await restricted(runtime, async tx => {
        const [corrected] =
          await tx`update claim set category = 'vehicle' where id = ${draft.id} returning category`;
        assert.equal(corrected.category, 'vehicle');
        const [submitted] = await tx`
        update claim set case_lifecycle_state = 'submitted' where id = ${draft.id} returning case_lifecycle_state`;
        assert.equal(submitted.case_lifecycle_state, 'submitted');
      });
    }
  );
}
