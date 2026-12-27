import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { actor, importDomain } from './claim-correspondence-domain.fixture';
import {
  homeActor,
  insertEntry,
  outboundInput,
  restricted,
  type Connection,
} from './claim-correspondence.fixture';
import { approvedPdf, receivedCase, sendDispatch } from './claim-recipient-proof-evidence.fixture';
import { badEvent, correct, hour, observe, staff } from './claim-recipient-proof-sql.fixture';

type Tx = postgres.TransactionSql;
type Correspondence = typeof import('../../domain-claims/src/claims/correspondence');
const refusedCheck = { code: '23514' };
// Tab, newline, no-break space, zero width space, byte order mark, Hangul filler.
const blanks = ['\t', '\n', '\u00a0', '\u200b', '\ufeff', '\u3164', ' \t\u00a0\u200b\n '];

async function sentCase(connections: Connection) {
  const { claim, bases } = await receivedCase(connections);
  const entry = await sendDispatch(connections, claim, bases);
  const document = await approvedPdf(connections, claim);
  const command = <T>(run: (tx: Tx) => Promise<T>) =>
    restricted(connections.runtime, async tx => {
      await staff(tx);
      return run(tx);
    });
  const deliver = (reference: string, attestation = 'The recipient attested this event') =>
    command(
      tx => tx`insert into claim_correspondence_observations
        (tenant_id, claim_id, correspondence_id, correlation_id, kind, event_at, receipt_reference, attestation)
        values (${entry.tenant_id}, ${entry.claim_id}, ${entry.id}, ${randomUUID()}, 'delivered',
          ${hour(10)}, ${reference}, ${attestation}) returning id`
    );
  return { claim, bases, entry, document, command, deliver };
}

export async function proveOfficeReceiptCommand(connections: Connection) {
  // Astra 3: the office receipt of the fixture with a trailing tab.
  const { claim, entry } = await sentCase(connections);
  const { session, authority } = actor(homeActor, 'staff', claim.tenant, null);
  const api = await importDomain<Correspondence>('/claims/correspondence');
  assert.deepEqual(
    await api.recordCorrespondenceObservation(session, authority, {
      claimId: claim.id,
      correspondenceId: entry.id,
      correlationId: randomUUID(),
      kind: 'acknowledged',
      eventAt: hour(12),
      attestation: 'Claimed acknowledgment',
      evidence: { receiptReference: 'OFFICE-FIXTURE\t' },
    }),
    { ok: false, code: 'invalid' }
  );
}

export async function proveOfficeReceiptText(connections: Connection) {
  const { deliver } = await sentCase(connections);
  for (const reference of [
    'OFFICE-FIXTURE\t',
    '\u00a0office-fixture',
    'Office-Fixture\n',
    '\u200bOFFICE-FIXTURE\u200b',
    'OFFICE\u200b-FIXTURE',
    'OFFICE \u00a0\t- FIXTURE',
    'OFFICE\u2011FIXTURE',
    'OFFICE\u2013FIXTURE',
    '\uff2f\uff26\uff26\uff29\uff23\uff25-FIXTURE',
  ])
    await assert.rejects(deliver(reference), badEvent, JSON.stringify(reference));
}

export async function proveReferenceCharacters(connections: Connection) {
  const { claim, bases, command, deliver } = await sentCase(connections);
  for (const hidden of ['\t', '\n', '\u0001', '\u007f', '\u0085', '\u200b', '\u202e', '\ufeff']) {
    const text = `REF${hidden}77`;
    await assert.rejects(deliver(text), refusedCheck, JSON.stringify(text));
    await assert.rejects(
      command(tx => reserveWith(tx, outboundInput(claim, bases), 'claims@example.test', text)),
      refusedCheck,
      JSON.stringify(text)
    );
  }
  const { session, authority } = actor(homeActor, 'staff', claim.tenant, null);
  const api = await importDomain<Correspondence>('/claims/correspondence');
  const refused = await api.recordCorrespondenceObservation(session, authority, {
    claimId: claim.id,
    correspondenceId: randomUUID(),
    correlationId: randomUUID(),
    kind: 'delivered',
    eventAt: hour(10),
    attestation: 'The recipient attested this event',
    evidence: { receiptReference: 'REF\u200b77' },
  });
  assert.deepEqual(refused, { ok: false, code: 'invalid' });
  // Visible text with an ordinary or no-break space stays a valid external reference.
  assert.equal((await deliver('REF 77\u00a0A')).length, 1);
}

async function reserveWith(
  tx: Tx,
  entry: ReturnType<typeof outboundInput>,
  destination: string,
  source: string
) {
  await tx`insert into claim_correspondence_dispatch_proofs
    (tenant_id, claim_id, correspondence_id, destination, address_source, source_reference)
    values (${entry.tenant_id}, ${entry.claim_id}, ${entry.id}, ${destination},
      'official_register', ${source})`;
  await insertEntry(tx, entry);
}

export async function proveBlankText(connections: Connection) {
  const { claim, bases, entry, command, deliver } = await sentCase(connections);
  const [delivery] = await command(tx => observe(tx, entry, 'delivered', hour(10)));
  for (const blank of blanks) {
    const label = JSON.stringify(blank);
    const reserve = (destination: string, source: string) =>
      command(tx => reserveWith(tx, outboundInput(claim, bases), destination, source));
    await assert.rejects(reserve(blank, 'Directory'), refusedCheck, label);
    await assert.rejects(reserve('claims@example.test', blank), refusedCheck, label);
    await assert.rejects(deliver(blank), refusedCheck, label);
    await assert.rejects(deliver('REF-78', blank), refusedCheck, label);
    await assert.rejects(
      command(tx => correct(tx, entry, delivery.id, randomUUID(), blank)),
      refusedCheck,
      label
    );
  }
  await command(tx =>
    reserveWith(tx, outboundInput(claim, bases), 'Claims office\nExample street 1', 'Page 4')
  );
}
