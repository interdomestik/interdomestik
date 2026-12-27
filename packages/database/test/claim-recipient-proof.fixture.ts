import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ROLES } from '../../shared-auth';
import { actor, importDomain } from './claim-correspondence-domain.fixture';
import {
  approve,
  attest,
  enrolledCase,
  ownerA,
  publish,
  setActor,
  setup,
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
  type Connection,
} from './claim-correspondence.fixture';
import { dispatch, fixture, hour, observe, staff } from './claim-recipient-proof-sql.fixture';

type Correspondence = typeof import('../../domain-claims/src/claims/correspondence');
type CorrespondenceRead = typeof import('../../domain-claims/src/claims/correspondence-read');

export async function proveCommands(connections: Connection) {
  const { claim, bases } = await fixture(connections);
  const { session, authority } = actor(homeActor, 'staff', claim.tenant, null);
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
  const api = await importDomain<Correspondence>('/claims/correspondence');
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
  assert.deepEqual(await api.recordCorrespondenceObservation(session, authority, event), delivered);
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
  assert.deepEqual(
    await api.correctCorrespondenceObservation(session, authority, {
      ...correction,
      correlationId: randomUUID(),
    }),
    { ok: false, code: 'conflict' }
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
      await api.recordOutboundCorrespondenceWithProof(blocked.session, blocked.authority, payload),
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
}

export async function proveReplyFollowUp(connections: Connection) {
  const { runtime } = connections;
  const { claim, bases } = await fixture(connections);
  const entry = { ...outboundInput(claim, bases), occurred_at: hour(9), follow_up_at: hour(10) };
  await restricted(runtime, async tx => {
    await staff(tx);
    await dispatch(tx, entry);
    await observe(tx, entry, 'delivered', hour(11));
  });

  const { session, authority } = actor(homeActor, 'staff', claim.tenant, null);
  const api = await importDomain<CorrespondenceRead>('/claims/correspondence-read');
  const checkFollowUp = async (answered: boolean, total: number) => {
    const page = await api.listClaimCorrespondence(session, authority, {
      claimId: claim.id,
      page: 1,
      perPage: 10,
    });
    assert.ok(page.ok);
    assert.equal(page.total, total);
    const outbound = page.entries.find(row => row.id === entry.id);
    assert.ok(outbound);
    assert.equal(outbound.followUpAt, hour(10));
    assert.equal(outbound.answered, answered);
    assert.equal(outbound.overdue, !answered);
  };
  await checkFollowUp(false, 1);

  const reply = { ...inboundInput(claim), occurred_at: hour(12), in_reply_to_id: entry.id };
  await restricted(runtime, tx => insertEntry(tx, reply));
  await checkFollowUp(true, 2);
  await restricted(runtime, async tx => {
    await staff(tx);
    const [state] = await tx`select active_acknowledged_id from claim_correspondence_dispatch_proofs
      where correspondence_id = ${entry.id}`;
    assert.equal(state.active_acknowledged_id, null);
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
  const basisFile = await restricted(runtime, async tx => {
    await setActor(tx, ownerA, 'member');
    return insertDocument(tx, { ...documentInput(claim), uploaded_by: ownerA });
  });
  const bases = await restricted(runtime, async tx => {
    await staff(tx);
    return createBases(tx, claim, basisFile);
  });
  const dispatchEntry = { ...outboundInput(claim, bases), occurred_at: hour(9) };
  const { session, authority } = actor(homeActor, 'staff', claim.tenant, null);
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
}
