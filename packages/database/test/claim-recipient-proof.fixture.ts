import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { ROLES } from '../../shared-auth';
import { actor, importDomain, withDomainPools } from './claim-correspondence-domain.fixture';
import {
  approve,
  attest,
  enrolledCase,
  publish,
  setup,
} from './claim-correspondence-inbound-pilot.fixture';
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

type Tx = postgres.TransactionSql;
type Entry = ReturnType<typeof outboundInput>;
export const refusal = { code: 'P1206' };
export const conflict = { code: 'P1205' };
export const badDocument = { code: 'P1203' };
export const badEvent = { code: 'P1204' };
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
  for (const document of documents) await insertLink(tx, linkInput(entry, document));
}

export function observe(
  tx: Tx,
  entry: Entry,
  kind: 'delivered' | 'acknowledged',
  eventAt: string,
  correlationId = randomUUID(),
  evidenceDocumentId?: string
) {
  return tx<{ id: string }[]>`insert into claim_correspondence_observations
    (tenant_id, claim_id, correspondence_id, correlation_id, kind, event_at, evidence_document_id,
      receipt_reference, attestation)
      values (${entry.tenant_id}, ${entry.claim_id}, ${entry.id}, ${correlationId}, ${kind}, ${eventAt},
        ${evidenceDocumentId ?? null}, ${evidenceDocumentId ? null : 'EXAMPLE-RECEIPT'},
        'The recipient attested this event for the complete manifest') returning id`;
}

export function correct(tx: Tx, entry: Entry, observationId: string, correlationId = randomUUID()) {
  return tx<{ id: string }[]>`insert into claim_correspondence_observations
    (tenant_id, claim_id, correspondence_id, correlation_id, kind, event_at, corrects_id, correction_reason)
    values (${entry.tenant_id}, ${entry.claim_id}, ${entry.id}, ${correlationId}, 'correction',
      ${hour(13)}, ${observationId}, 'The recipient supplied a corrected receipt') returning id`;
}

export async function mark(admin: postgres.Sql, id: string) {
  const [row] = await admin<{ uploaded_at: Date }[]>`
    select uploaded_at from claim_document_upload_times where document_id = ${id}`;
  return row.uploaded_at.toISOString();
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
  await restricted(runtime, tx => insertDocument(tx, documentInput(claim, uncited.id)));
  assert.ok(Date.parse(await mark(admin, uncited.id)) > Date.parse(first));
}

export async function proveCommands(connections: Connection) {
  const { admin, runtime } = connections;
  const { claim, bases } = await fixture(connections);
  type Correspondence = typeof import('@interdomestik/domain-claims/claims/correspondence');
  const staffActor = actor(homeActor, 'staff', claim.tenant, null);
  const payload = {
    claimId: claim.id,
    correlationId: randomUUID(),
    partyKind: 'insurer',
    partyOrganisation: 'Example insurer',
    channel: 'email',
    body: 'Synthetic dispatch',
    occurredAt: hour(9),
    recoveryAuthorityId: bases.recovery.id,
    representationAuthorityId: bases.representation.id,
    recipientProof: {
      destination: 'staff@example.test',
      addressSource: 'official_register',
      sourceReference: 'Directory',
    },
  };
  await withDomainPools(admin, runtime, async () => {
    const api = await importDomain<Correspondence>('/claims/correspondence');
    const { session, authority } = staffActor;
    const result = await api.recordOutboundCorrespondenceWithProof(session, authority, payload);
    assert.ok(result.ok);
    const query = { claimId: claim.id, correspondenceId: result.correspondenceId };
    assert.deepEqual(
      await api.recordOutboundCorrespondenceWithProof(session, authority, payload),
      result
    );
    const { recipientProof, ...legacyPayload } = payload;
    assert.deepEqual(await api.recordOutboundCorrespondence(session, authority, legacyPayload), {
      ok: false,
      code: 'conflict',
    });
    assert.deepEqual(
      await api.recordOutboundCorrespondenceWithProof(session, authority, {
        ...payload,
        recipientProof: { ...recipientProof, destination: 'another@example.test' },
      }),
      { ok: false, code: 'conflict' }
    );
    const sent = await api.readCorrespondenceRecipientProof(session, authority, query);
    assert.ok(sent.ok);
    assert.equal(sent.state, 'sent');

    const event = {
      ...query,
      correlationId: randomUUID(),
      eventAt: hour(10),
      kind: 'delivered',
      attestation: 'The external receipt confirms arrival',
      evidence: { receiptReference: 'TEST-777' },
    };
    const delivered = await api.recordCorrespondenceObservation(session, authority, event);
    assert.ok(delivered.ok);
    assert.deepEqual(
      await api.recordCorrespondenceObservation(session, authority, event),
      delivered
    );
    assert.deepEqual(
      await api.recordCorrespondenceObservation(session, authority, {
        ...event,
        attestation: 'Changed evidence',
      }),
      { ok: false, code: 'conflict' }
    );
    const correction = {
      ...query,
      correlationId: randomUUID(),
      eventAt: hour(11),
      correctsId: delivered.observationId,
      reason: 'The external reference was withdrawn',
    };
    const corrected = await api.correctCorrespondenceObservation(session, authority, correction);
    assert.ok(corrected.ok);
    assert.deepEqual(
      await api.correctCorrespondenceObservation(session, authority, correction),
      corrected
    );
    const state = await api.readCorrespondenceRecipientProof(session, authority, query);
    assert.ok(state.ok);
    assert.equal(state.state, 'sent');
    const legacy = await api.recordOutboundCorrespondence(session, authority, {
      ...legacyPayload,
      correlationId: randomUUID(),
    });
    assert.ok(legacy.ok);
    assert.deepEqual(
      await api.readCorrespondenceRecipientProof(session, authority, {
        ...query,
        correspondenceId: legacy.correspondenceId,
      }),
      { ok: true, state: 'unknown', correspondenceId: legacy.correspondenceId }
    );
    for (const role of [
      ROLES.admin,
      ROLES.super_admin,
      ROLES.tenant_admin,
      ROLES.branch_manager,
      ROLES.agent,
      ROLES.member,
    ]) {
      const blocked = actor(homeActor, role, claim.tenant, null);
      const forbidden = { ok: false, code: 'forbidden' };
      assert.deepEqual(
        await api.recordOutboundCorrespondenceWithProof(
          blocked.session,
          blocked.authority,
          payload
        ),
        forbidden
      );
      assert.deepEqual(
        await api.recordCorrespondenceObservation(blocked.session, blocked.authority, event),
        forbidden
      );
      assert.deepEqual(
        await api.correctCorrespondenceObservation(blocked.session, blocked.authority, correction),
        forbidden
      );
      assert.deepEqual(
        await api.readCorrespondenceRecipientProof(blocked.session, blocked.authority, query),
        forbidden
      );
    }
  });
}

export async function proveEarlierReceivedEvidence(connections: Connection) {
  const { admin, runtime } = connections;
  await setup(connections);
  const claim = await enrolledCase(admin);
  const document = await approve(connections, claim, 'intended-for-member');
  assert.equal(await attest(admin, document), true);
  await restricted(runtime, async tx => {
    await staff(tx);
    await publish(tx, document);
  });
  const basisFile = await restricted(runtime, tx => insertDocument(tx, documentInput(claim)));
  const bases = await restricted(runtime, tx => createBases(tx, claim, basisFile));
  const dispatchEntry = { ...outboundInput(claim, bases), occurred_at: hour(9) };
  type Correspondence = typeof import('@interdomestik/domain-claims/claims/correspondence');
  const { session, authority } = actor(homeActor, 'staff', claim.tenant, null);
  await withDomainPools(admin, runtime, async () => {
    const api = await importDomain<Correspondence>('/claims/correspondence');
    for (const receivedHour of [8, 10]) {
      const result = await api.recordInboundCorrespondence(session, authority, {
        claimId: claim.id,
        correlationId: randomUUID(),
        partyKind: 'insurer',
        partyOrganisation: 'Synthetic insurer',
        channel: 'email',
        occurredAt: hour(receivedHour),
        body: 'Synthetic document receipt',
        receivedDocumentIds: [document.id],
      });
      assert.ok(result.ok);
    }
    await restricted(runtime, async tx => {
      await staff(tx);
      await dispatch(tx, dispatchEntry);
    });
    const input = {
      claimId: claim.id,
      correspondenceId: dispatchEntry.id,
      correlationId: randomUUID(),
      kind: 'acknowledged',
      eventAt: hour(12),
      attestation: 'Claimed acknowledgment',
    };
    assert.deepEqual(
      await api.recordCorrespondenceObservation(session, authority, {
        ...input,
        evidence: { documentId: document.id },
      }),
      { ok: false, code: 'document_invalid' }
    );
    assert.deepEqual(
      await api.recordCorrespondenceObservation(session, authority, {
        ...input,
        evidence: { receiptReference: 'OFFICE-FIXTURE' },
      }),
      { ok: false, code: 'invalid' }
    );
  });
}
