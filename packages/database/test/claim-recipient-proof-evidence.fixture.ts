import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { actor, importDomain } from './claim-correspondence-domain.fixture';
import {
  approve,
  attest,
  enrolledCase,
  ownerA,
  publish,
  setActor,
  staffPeer,
} from './claim-correspondence-inbound-pilot.fixture';
import {
  createBases,
  documentInput,
  homeActor,
  inboundInput,
  insertDocument,
  insertEntry,
  outboundInput,
  restricted,
  revoke,
  type Case,
  type Connection,
  type Document,
} from './claim-correspondence.fixture';
import {
  badDocument,
  badEvent,
  dispatch,
  hour,
  observe,
  staff,
} from './claim-recipient-proof-sql.fixture';
import { runSequentially } from './in-order';

type Tx = postgres.TransactionSql;
type Correspondence = typeof import('../../domain-claims/src/claims/correspondence');
type Bases = Awaited<ReturnType<typeof createBases>>;

/** An enrolled case whose authorities stand on a file of the member. */
export async function receivedCase({ admin, runtime }: Connection) {
  const claim = await enrolledCase(admin);
  const basisFile = await restricted(runtime, async tx => {
    await setActor(tx, ownerA, 'member');
    return insertDocument(tx, { ...documentInput(claim), uploaded_by: ownerA });
  });
  const bases = await restricted(runtime, async tx => {
    await staff(tx);
    return createBases(tx, claim, basisFile);
  });
  return { claim, bases };
}

/** An approved, verified and published PDF. Every PDF of the fixture has the same bytes. */
export async function approvedPdf(connections: Connection, claim: Case) {
  await connections.admin`select pg_sleep(0.01)`;
  const document = await approve(connections, claim, 'intended-for-member');
  assert.equal(await attest(connections.admin, document), true);
  await restricted(connections.runtime, async tx => {
    await staff(tx);
    await publish(tx, document);
  });
  return document;
}

/** Registers the PDF as received. The times are the ones the writer supplies. */
export async function registerPdf(
  { runtime }: Connection,
  claim: Case,
  document: Document,
  times: { occurred_at: string; created_at?: string },
  within?: Tx
) {
  const entry = { ...inboundInput(claim), ...times };
  const write = async (tx: Tx) => {
    await staff(tx);
    await tx`insert into claim_correspondence_received_seals
      (tenant_id, claim_id, correspondence_id, document_count)
      values (${claim.tenant}, ${claim.id}, ${entry.id}, 1)`;
    await insertEntry(tx, entry);
    await tx`insert into claim_correspondence_received_documents
      (tenant_id, claim_id, correspondence_id, claim_document_id)
      values (${claim.tenant}, ${claim.id}, ${entry.id}, ${document.id})`;
  };
  await (within ? write(within) : restricted(runtime, write));
}

/** A proven dispatch that the office states for 09:00. */
export async function sendDispatch({ admin, runtime }: Connection, claim: Case, bases: Bases) {
  await admin`select pg_sleep(0.01)`;
  const entry = { ...outboundInput(claim, bases), occurred_at: hour(9) };
  await restricted(runtime, async tx => {
    await staff(tx);
    await dispatch(tx, entry);
  });
  return entry;
}

function acknowledgeWith(
  { runtime }: Connection,
  entry: ReturnType<typeof outboundInput>,
  eventAt: string,
  document: Document
) {
  return restricted(runtime, async tx => {
    await staff(tx);
    return observe(tx, entry, 'acknowledged', eventAt, randomUUID(), document.id);
  });
}

export async function proveSuppliedTimes(connections: Connection) {
  // Astra 1: at 08:59 register a received PDF with occurred_at and created_at supplied as 09:01.
  // Dispatch at 09:00, acknowledge at 09:02. The database wrote the link before the dispatch.
  const { claim, bases } = await receivedCase(connections);
  const document = await approvedPdf(connections, claim);
  const supplied = '2020-12-27T09:01:00.000Z';
  await registerPdf(connections, claim, document, { occurred_at: supplied, created_at: supplied });
  const entry = await sendDispatch(connections, claim, bases);
  await assert.rejects(
    acknowledgeWith(connections, entry, '2020-12-27T09:02:00.000Z', document),
    badDocument
  );
}

export async function proveDatabaseOrder(connections: Connection) {
  const { runtime } = connections;
  const { claim, bases } = await receivedCase(connections);
  const held = await approvedPdf(connections, claim);
  const entry = await sendDispatch(connections, claim, bases);
  // The office held this PDF before the dispatch and registers it only afterwards.
  await registerPdf(connections, claim, held, { occurred_at: hour(10) });
  await assert.rejects(acknowledgeWith(connections, entry, hour(12), held), badDocument);
  // The same bytes under a new document id stay the same PDF.
  const copy = await approvedPdf(connections, claim);
  await registerPdf(connections, claim, copy, { occurred_at: hour(10) });
  await assert.rejects(acknowledgeWith(connections, entry, hour(12), copy), badDocument);

  // The runtime role cannot name the time that decides.
  await assert.rejects(
    restricted(runtime, async tx => {
      await staff(tx);
      await tx`insert into claim_correspondence_received_documents
        (tenant_id, claim_id, correspondence_id, claim_document_id, created_at)
        values (${claim.tenant}, ${claim.id}, ${randomUUID()}, ${held.id}, now())`;
    }),
    { code: '42501' }
  );

  const later = await receivedCase(connections);
  const sent = await sendDispatch(connections, later.claim, later.bases);
  const reply = await approvedPdf(connections, later.claim);
  await registerPdf(connections, later.claim, reply, { occurred_at: hour(10) });
  // The stated event stays bounded by the dispatch and by the database clock.
  await runSequentially([hour(8), new Date(Date.now() + 60000).toISOString()], async eventAt => {
    await assert.rejects(
      restricted(runtime, async tx => {
        await staff(tx);
        await observe(tx, sent, 'acknowledged', eventAt);
      }),
      badEvent
    );
  });
  assert.equal((await acknowledgeWith(connections, sent, hour(12), reply)).length, 1);
}

export async function proveReplayBeforeEvidence(connections: Connection) {
  const { admin, runtime } = connections;
  const { claim, bases } = await receivedCase(connections);
  const { session, authority } = actor(homeActor, 'staff', claim.tenant, null);
  const api = await importDomain<Correspondence>('/claims/correspondence');
  const outbound = {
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
      destination: 'claims@example.test',
      addressSource: 'official_register',
      sourceReference: 'Directory',
    },
  };
  const sent = await api.recordOutboundCorrespondenceWithProof(session, authority, outbound);
  assert.ok(sent.ok);
  const document = await approvedPdf(connections, claim);
  await registerPdf(connections, claim, document, { occurred_at: hour(10) });
  const acknowledgment = {
    claimId: claim.id,
    correspondenceId: sent.correspondenceId,
    correlationId: randomUUID(),
    kind: 'acknowledged',
    eventAt: hour(12),
    attestation: 'The insurer confirms the complete manifest',
    evidence: { documentId: document.id },
  };
  const send = (input: object) => api.recordCorrespondenceObservation(session, authority, input);
  const first = await send(acknowledgment);
  assert.ok(first.ok);

  // Astra 4: register the earlier 08:00 receipt of the PDF, then retry the identical request.
  await registerPdf(connections, claim, document, { occurred_at: hour(8) });
  assert.deepEqual(await send(acknowledgment), first);
  await admin`update claim_inbound_pilot_cases set paused = true where claim_id = ${claim.id}`;
  assert.deepEqual(await send(acknowledgment), first);
  // The same key with other input is a conflict, whatever its evidence is worth.
  assert.deepEqual(await send({ ...acknowledgment, eventAt: hour(13) }), {
    ok: false,
    code: 'conflict',
  });
  // A new request meets today's facts.
  assert.deepEqual(await send({ ...acknowledgment, correlationId: randomUUID() }), {
    ok: false,
    code: 'document_invalid',
  });

  await restricted(runtime, async tx => {
    await staff(tx);
    await revoke(tx, bases.representation);
  });
  assert.deepEqual(
    await api.recordOutboundCorrespondenceWithProof(session, authority, outbound),
    sent
  );

  await admin`update claim set "staffId" = ${staffPeer} where id = ${claim.id}`;
  const forbidden = { ok: false, code: 'forbidden' };
  assert.deepEqual(await send(acknowledgment), forbidden);
  assert.deepEqual(
    await api.recordOutboundCorrespondenceWithProof(session, authority, outbound),
    forbidden
  );
}
