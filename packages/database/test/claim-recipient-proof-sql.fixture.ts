import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import {
  createBases,
  documentInput,
  homeActor,
  insertClaim,
  insertDocument,
  insertEntry,
  insertLink,
  linkInput,
  outboundInput,
  restricted,
  type Case,
  type Connection,
  type StoredDocument,
} from './claim-correspondence.fixture';
import { runSequentially } from './in-order';

export { claimDocuments as docs } from '../src/schema';

type Tx = postgres.TransactionSql;
type Entry = ReturnType<typeof outboundInput>;
export const refusal = { code: 'P1206' };
export const conflict = { code: 'P1205' };
export const badDocument = { code: 'P1203' };
export const badEvent = { code: 'P1204' };
export const wrongIsolation = { code: 'P1207' };
export const filteredOwner = { code: 'P1208' };
export const hour = (time: number) => `2020-12-27T${String(time).padStart(2, '0')}:00:00.000Z`;

export function staff(tx: Tx, actor = homeActor, role = 'staff', branch = '') {
  return tx`select set_config('app.current_actor_id', ${actor}, true),
    set_config('app.current_actor_role', ${role}, true),
    set_config('app.current_actor_branch_id', ${branch}, true)`;
}

export function reserve(tx: Tx, entry: Entry) {
  return tx`insert into claim_correspondence_dispatch_proofs
    (tenant_id, claim_id, correspondence_id, destination, address_source, source_reference)
    values (${entry.tenant_id}, ${entry.claim_id}, ${entry.id}, 'receipts@example.test',
      'official_register', 'Official directory entry')`;
}

export async function fixture({ admin, runtime }: Connection) {
  const claim = await insertClaim(admin);
  const evidence = await restricted(runtime, tx => insertDocument(tx, documentInput(claim)));
  const bases = await restricted(runtime, tx => createBases(tx, claim, evidence));
  return { claim, bases };
}

export async function dispatch(tx: Tx, entry: Entry, documents: readonly StoredDocument[] = []) {
  await reserve(tx, entry);
  await insertEntry(tx, entry);
  await runSequentially(documents, async document => {
    await insertLink(tx, linkInput(entry, document));
  });
}

export function observe(
  tx: Tx,
  entry: Entry,
  kind: 'delivered' | 'acknowledged',
  eventAt: string,
  correlationId = randomUUID(),
  evidenceDocumentId?: string,
  reference = 'EXAMPLE-RECEIPT'
) {
  return tx<{ id: string }[]>`insert into claim_correspondence_observations
    (tenant_id, claim_id, correspondence_id, correlation_id, kind, event_at, evidence_document_id,
      receipt_reference, attestation)
      values (${entry.tenant_id}, ${entry.claim_id}, ${entry.id}, ${correlationId}, ${kind}, ${eventAt},
        ${evidenceDocumentId ?? null}, ${evidenceDocumentId ? null : reference},
        'The recipient attested this event for the complete manifest') returning id`;
}

export function correct(
  tx: Tx,
  entry: Entry,
  observationId: string,
  correlationId = randomUUID(),
  reason = 'The recipient supplied a corrected receipt'
) {
  return tx<{ id: string }[]>`insert into claim_correspondence_observations
    (tenant_id, claim_id, correspondence_id, correlation_id, kind, event_at, corrects_id, correction_reason)
    values (${entry.tenant_id}, ${entry.claim_id}, ${entry.id}, ${correlationId}, 'correction',
      ${hour(13)}, ${observationId}, ${reason}) returning id`;
}

export async function mark(admin: postgres.Sql, id: string) {
  const [row] = await admin<{ uploaded_at: string }[]>`
    select uploaded_at::text from claim_document_upload_times where document_id = ${id}`;
  return new Date(row.uploaded_at).toISOString();
}

export async function proveUncitedReplacement(
  admin: postgres.Sql,
  runtime: postgres.Sql,
  claim: Case,
  uncited: StoredDocument
) {
  // Upload D 08:00, delete, new D under the same id 10:00.
  const first = await mark(admin, uncited.id);
  const removed = await restricted(
    runtime,
    tx => tx`delete from claim_documents where id = ${uncited.id} returning id`
  );
  assert.deepEqual([...removed], [{ id: uncited.id }]);
  assert.equal(
    (await admin`select from claim_document_upload_times where document_id = ${uncited.id}`).length,
    0
  );
  await admin`select pg_sleep(0.01)`;
  await restricted(runtime, tx => insertDocument(tx, documentInput(claim, uncited.id)));
  assert.ok(Date.parse(await mark(admin, uncited.id)) > Date.parse(first));
}

/** Every writer and reader time zone pairing keeps the same upload time. */
export async function proveZonePairs(connections: Connection) {
  const { admin, runtime } = connections;
  const { claim, bases } = await fixture(connections);
  const zones = ['UTC', 'Europe/Skopje', 'America/New_York'];
  await runSequentially(zones, async writerZone => {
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
    await runSequentially(zones, async readerZone => {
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
    });
  });
}
