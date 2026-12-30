import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { actor, importDomain } from './claim-correspondence-domain.fixture';
import {
  assignedBranch,
  otherBranch,
  staffPeer,
} from './claim-correspondence-inbound-pilot.fixture';
import {
  documentInput,
  foreignTenant,
  homeActor,
  insertClaim,
  insertDocument,
  restricted,
  type Connection,
} from './claim-correspondence.fixture';
import { fixture, hour, mark } from './claim-recipient-proof-sql.fixture';

type Correspondence = typeof import('../../domain-claims/src/claims/correspondence');
type Authorities = typeof import('../../domain-claims/src/claims/case-authorities');
const forbidden = { ok: false, code: 'forbidden' } as const;

async function dispatchFixture(connections: Connection) {
  const { admin, runtime } = connections;
  const { claim, bases } = await fixture(connections);
  const selected = await restricted(runtime, tx => insertDocument(tx, documentInput(claim)));
  const occurredAt = await mark(admin, selected.id);
  const input = {
    claimId: claim.id,
    correlationId: randomUUID(),
    partyKind: 'insurer',
    partyOrganisation: 'Example insurer',
    channel: 'email',
    body: 'Synthetic external dispatch',
    occurredAt,
    recoveryAuthorityId: bases.recovery.id,
    representationAuthorityId: bases.representation.id,
    sharingAuthorityId: bases.sharing.id,
    sharingCoveredByConsentConfirmed: true,
    sharedDocumentIds: [selected.id],
    recipientProof: {
      destination: '12 Linden Street',
      addressSource: 'official_register',
      sourceReference: 'Directory 601',
    },
  };
  const api = await importDomain<Correspondence>('/claims/correspondence');
  const caller = actor(homeActor, 'staff', claim.tenant, null);
  const send = (payload = input) =>
    api.recordOutboundCorrespondenceWithProof(caller.session, caller.authority, payload);
  return { claim, bases, selected, input, api, caller, send };
}

async function assertDispatchEffects({ admin }: Connection, claimId: string, total: number) {
  const [counts] = await admin`
    select
      (select count(*)::int from claim_correspondence where claim_id = ${claimId}) as entries,
      (select count(*)::int from claim_correspondence_dispatch_proofs where claim_id = ${claimId}) as proofs,
      (select count(*)::int from claim_correspondence_dispatch_files where claim_id = ${claimId}) as files,
      (select count(*)::int from audit_log where action = 'claim_correspondence.recorded'
        and metadata->>'claimId' = ${claimId}) as audits
  `;
  assert.deepEqual(counts, { entries: total, proofs: total, files: total, audits: total });
}

export async function proveDispatchCommandRace(connections: Connection) {
  const { claim, bases, input, api, caller, send } = await dispatchFixture(connections);
  const authorities = await importDomain<Authorities>('/claims/case-authorities');
  const revoke = () =>
    authorities.revokeCaseAuthority(caller.session, caller.authority, {
      claimId: claim.id,
      authorityId: bases.representation.id,
    });

  // These are separate product transactions on the two-connection restricted pool.
  const first = send();
  const second = send();
  const [written, replay] = await Promise.all([first, second]);
  assert.ok(written.ok);
  assert.deepEqual(replay, written);
  assert.ok((await revoke()).ok);
  assert.deepEqual(await send(), written);
  assert.deepEqual(await send({ ...input, body: 'Changed after the lost response' }), {
    ok: false,
    code: 'conflict',
  });
  assert.deepEqual(await send({ ...input, correlationId: randomUUID() }), {
    ok: false,
    code: 'authority_invalid',
  });
  await assertDispatchEffects(connections, claim.id, 1);

  const query = { claimId: claim.id, correspondenceId: written.correspondenceId };
  const event = {
    ...query,
    correlationId: randomUUID(),
    kind: 'delivered',
    eventAt: hour(8),
    attestation: 'The receipt confirms delivery',
    evidence: { receiptReference: 'DLV 17' },
  };
  assert.deepEqual(
    await api.recordCorrespondenceObservation(caller.session, caller.authority, event),
    { ok: false, code: 'invalid' }
  );
  const sent = await api.readCorrespondenceRecipientProof(caller.session, caller.authority, query);
  assert.ok(sent.ok && sent.state === 'sent');
  assert.deepEqual(sent.observations, []);
  assert.deepEqual(
    sent.manifest.map(file => file.uploadedAt.toISOString()),
    [input.occurredAt]
  );
}

export async function proveDispatchCommandFileLoss(connections: Connection) {
  const { admin, runtime } = connections;
  const { claim, selected, input, send } = await dispatchFixture(connections);
  await admin`delete from claim_documents where id = ${selected.id}`;
  const denied = { ok: false, code: 'document_invalid' };
  assert.deepEqual(await send(), denied);
  await assertDispatchEffects(connections, claim.id, 0);
  await admin`select pg_sleep(0.01)`;
  await restricted(runtime, tx => insertDocument(tx, documentInput(claim, selected.id)));
  assert.ok(Date.parse(await mark(admin, selected.id)) > Date.parse(input.occurredAt));
  assert.deepEqual(await send(), denied);
  await assertDispatchEffects(connections, claim.id, 0);
}

export async function proveDispatchCommandScope(connections: Connection) {
  const { admin } = connections;
  const { claim, api, caller, input, send } = await dispatchFixture(connections);
  await admin`update claim set branch_id = ${assignedBranch} where id = ${claim.id}`;
  const written = await send();
  assert.ok(written.ok); // Branchless staff have an exact live assignment.
  const query = { claimId: claim.id, correspondenceId: written.correspondenceId };
  const event = {
    ...query,
    correlationId: randomUUID(),
    kind: 'delivered',
    eventAt: input.occurredAt,
    attestation: 'Delivered at the desk',
    evidence: { receiptReference: 'DLV 18' },
  };
  const observation = await api.recordCorrespondenceObservation(
    caller.session,
    caller.authority,
    event
  );
  assert.ok(observation.ok);
  const correction = {
    ...query,
    correlationId: randomUUID(),
    correctsId: observation.observationId,
    eventAt: input.occurredAt,
    reason: 'Wrong desk',
  };
  const otherClaim = await insertClaim(admin, { tenant: foreignTenant });
  const denials = [
    { viewer: caller, claimId: otherClaim.id },
    { viewer: actor(homeActor, 'staff', claim.tenant, otherBranch), claimId: claim.id },
    { viewer: actor(staffPeer, 'staff', claim.tenant, null), claimId: claim.id },
  ];
  async function assertDenied({
    viewer: { session, authority },
    claimId,
  }: (typeof denials)[number]) {
    assert.deepEqual(
      await api.recordOutboundCorrespondenceWithProof(session, authority, { ...input, claimId }),
      forbidden
    );
    assert.deepEqual(
      await api.recordCorrespondenceObservation(session, authority, { ...event, claimId }),
      forbidden
    );
    assert.deepEqual(
      await api.correctCorrespondenceObservation(session, authority, { ...correction, claimId }),
      forbidden
    );
    assert.deepEqual(
      await api.readCorrespondenceRecipientProof(session, authority, { ...query, claimId }),
      forbidden
    );
  }
  const [wrongTenant, wrongBranch, unassigned] = denials;
  await assertDenied(wrongTenant);
  await assertDenied(wrongBranch);
  await assertDenied(unassigned);
}
