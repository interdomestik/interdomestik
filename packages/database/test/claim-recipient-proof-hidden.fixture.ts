import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import {
  decisionDocument,
  ownerA,
  setActor,
  staffPeer,
} from './claim-correspondence-inbound-pilot.fixture';
import { homeActor, restricted, type Connection } from './claim-correspondence.fixture';
import {
  approvedPdf,
  receivedCase,
  registerPdf,
  sendDispatch,
} from './claim-recipient-proof-evidence.fixture';
import {
  badDocument,
  badEvent,
  filteredOwner,
  hour,
  observe,
  staff,
} from './claim-recipient-proof-sql.fixture';
import { runSequentially } from './in-order';
import { quoteIdentifier } from './rls-test-connection';

const samePdf = 'a'.repeat(64);

/**
 * Staff A decides on a PDF and never publishes it, then the case goes to staff B. The row rules hide
 * that decision from B. B sends a dispatch and registers the same bytes under a new document id.
 */
async function hiddenDecision(connections: Connection) {
  const { admin, runtime } = connections;
  const { claim, bases } = await receivedCase(connections);
  await admin`update claim set "staffId" = ${staffPeer} where id = ${claim.id}`;
  const earlier = decisionDocument(claim);
  await restricted(runtime, async tx => {
    await setActor(tx, staffPeer);
    await tx`insert into claim_inbound_upload_decisions
      (tenant_id, claim_id, correlation_id, classification, decided_by, role_basis, recipient_id,
        uploader_id, office_receipt_ref, document_id, bucket, file_path, file_name, mime_type, file_size, sha256)
      values (${claim.tenant}, ${claim.id}, ${randomUUID()}, 'intended-for-member', ${staffPeer},
        'staff', ${ownerA}, ${staffPeer}, 'earlier-receipt', ${earlier.id}, ${earlier.bucket},
        ${earlier.file_path}, ${earlier.name}, ${earlier.file_type}, ${earlier.file_size}, ${samePdf})`;
  });
  await admin`update claim set "staffId" = ${homeActor} where id = ${claim.id}`;
  const seen = await restricted(runtime, async tx => {
    await staff(tx);
    return tx`select from claim_inbound_upload_decisions where claim_id = ${claim.id}`;
  });
  assert.equal(seen.length, 0);
  const entry = await sendDispatch(connections, claim, bases);
  const document = await approvedPdf(connections, claim);
  await registerPdf(connections, claim, document, { occurred_at: hour(10) });
  return (reference?: string) =>
    restricted(runtime, async tx => {
      await staff(tx);
      return observe(
        tx,
        entry,
        'acknowledged',
        hour(12),
        randomUUID(),
        reference ? undefined : document.id,
        reference
      );
    });
}

export async function proveHiddenDecision(connections: Connection) {
  const acknowledge = await hiddenDecision(connections);
  await assert.rejects(acknowledge('EARLIER-RECEIPT'), badEvent);
  await assert.rejects(acknowledge(), badDocument);
}

/** The same case when the owner of the trigger is itself bound by the row rules. */
export async function proveFilteredOwner(connections: Connection) {
  const { admin, peerRole } = connections;
  assert.ok(peerRole);
  const role = quoteIdentifier(peerRole);
  const acknowledge = await hiddenDecision(connections);
  const [{ owner }] = await admin<{ owner: string }[]>`select current_user as owner`;
  const routine = 'function public.claim_recipient_observation_prepare()';
  try {
    await admin.unsafe(`
      grant select, update on all tables in schema public to ${role};
      grant execute on all functions in schema public to ${role};
      create policy wp12_filtered_owner on claim_correspondence_dispatch_proofs
        to ${role} using (true) with check (true);
      alter ${routine} owner to ${role}`);
    // Under these rules the lookup cannot see the contradiction, so it must not call it absent.
    const open: string[] = [];
    await runSequentially(['EARLIER-RECEIPT', undefined], async reference => {
      await assert
        .rejects(acknowledge(reference), filteredOwner)
        .catch(error => open.push(`${reference ?? 'same bytes'}: ${String(error)}`));
    });
    assert.deepEqual(open, []);
  } finally {
    await admin.unsafe(`
      alter ${routine} owner to ${quoteIdentifier(owner)};
      drop policy if exists wp12_filtered_owner on claim_correspondence_dispatch_proofs;
      revoke all on all tables in schema public from ${role};
      revoke all on all functions in schema public from ${role}`);
  }
}
