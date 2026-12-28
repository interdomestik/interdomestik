import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { actor, importDomain } from './claim-correspondence-domain.fixture';
import { decisionDocument, ownerA } from './claim-correspondence-inbound-pilot.fixture';
import {
  homeActor,
  insertEntry,
  outboundInput,
  restricted,
  type Connection,
} from './claim-correspondence.fixture';
import { approvedPdf, receivedCase, sendDispatch } from './claim-recipient-proof-evidence.fixture';
import { badEvent, correct, hour, observe, staff } from './claim-recipient-proof-sql.fixture';
import { runSequentially } from './in-order';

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
      tx => tx<{ id: string }[]>`insert into claim_correspondence_observations
        (tenant_id, claim_id, correspondence_id, correlation_id, kind, event_at, receipt_reference, attestation)
        values (${entry.tenant_id}, ${entry.claim_id}, ${entry.id}, ${randomUUID()}, 'delivered',
          ${hour(10)}, ${reference}, ${attestation}) returning id`
    );
  return { claim, bases, entry, document, command, deliver };
}
type SentCase = Awaited<ReturnType<typeof sentCase>>;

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
  const references = [
    'OFFICE-FIXTURE\t',
    '\u00a0office-fixture',
    'Office-Fixture\n',
    '\u200bOFFICE-FIXTURE\u200b',
    'OFFICE\u200b-FIXTURE',
    'OFFICE \u00a0\t- FIXTURE',
    'OFFICE\u2011FIXTURE',
    'OFFICE\u2013FIXTURE',
    '\uff2f\uff26\uff26\uff29\uff23\uff25-FIXTURE',
    'OFFICE\u2e3aFIXTURE',
    'OFFICE/FIXTURE',
    'office.fixture',
    'OFFICE_FIXTURE',
    'OFFICEFIXTURE',
    'Nr. OFFICE-FIXTURE',
    'Бр.OFFICE-FIXTURE/26',
    'O\u0301FFICE-FIXTURE',
  ];
  await runSequentially(references, reference =>
    assert.rejects(deliver(reference), badEvent, JSON.stringify(reference))
  );
}

/** Records the delivery with this reference, then takes it back so that the next one can stand. */
async function accepts({ entry, command, deliver }: SentCase, reference: string) {
  const [delivery] = await deliver(reference);
  assert.ok(delivery, JSON.stringify(reference));
  await command(tx => correct(tx, entry, delivery.id));
}

export async function proveOtherReferences(connections: Connection) {
  const sent = await sentCase(connections);
  const references = [
    'Бр. 03-1234/26',
    'KÖ-2026/77',
    'REF 77\u00a0A',
    'OFFICE-FIXTURE2',
    'XOFFICE-FIXTURE',
  ];
  await runSequentially(references, reference => accepts(sent, reference));
}

/** Outside the boundary of the rule: the signed attestation carries these, not the comparison. */
export async function proveReferenceBoundary(connections: Connection) {
  const sent = await sentCase(connections);
  const references = [
    '\u041eFFICE-FIXTURE', // Cyrillic О, a look-alike letter of another script
    'RefOFFICEFIXTURE', // a label joined without a separator
    'OFFICE\u2460FIXTURE', // the circled digit adds a digit
  ];
  await runSequentially(references, reference => accepts(sent, reference));
}

/** A second decision of the same case with its own office receipt number. */
async function sentCaseWithReceipt(connections: Connection, receipt: string) {
  const sent = await sentCase(connections);
  const { claim, command } = sent;
  const file = decisionDocument(claim);
  await command(
    tx => tx`insert into claim_inbound_upload_decisions
      (tenant_id, claim_id, correlation_id, classification, decided_by, role_basis, recipient_id,
        uploader_id, office_receipt_ref, document_id, bucket, file_path, file_name, mime_type, file_size, sha256)
      values (${claim.tenant}, ${claim.id}, ${randomUUID()}, 'intended-for-member', ${homeActor},
        'staff', ${ownerA}, ${homeActor}, ${receipt}, ${file.id}, ${file.bucket},
        ${file.file_path}, ${file.name}, ${file.file_type}, ${file.file_size}, ${'b'.repeat(64)})`
  );
  return sent;
}

export async function proveShortOfficeReceipts(connections: Connection) {
  const receipts = [
    ['15', '2026/15', '#15'],
    ['2026-15', '2026/155', 'Nr 2026/15'],
  ] as const;
  await runSequentially(receipts, async ([receipt, passes, refused]) => {
    const sent = await sentCaseWithReceipt(connections, receipt);
    await assert.rejects(sent.deliver(refused), badEvent, refused);
    await accepts(sent, passes);
  });
}

/**
 * Every code point, judged as owner with the predicate of the trigger. A character without an ASCII
 * letter or digit in its compatibility decomposition hides the number in none of the six forms. A
 * character that decomposes to one letter of the number does not hide it in place of that letter.
 */
export async function proveEveryCodePoint({ admin }: Connection) {
  const rows = await admin<{ kind: string; judged: number; misses: number; examples: unknown }[]>`
    with number as materialized (
      select 'OFFICE-FIXTURE'::text as o, claim_recipient_reference_key('OFFICE-FIXTURE') as office
    ), points as materialized (
      select i, chr(i) as c, lower(regexp_replace(normalize(chr(i), NFKD) collate "C",
        '[^A-Za-z0-9]+', '', 'g')) as ascii
      from (select generate_series(1, 55295) union all select generate_series(57344, 1114111)) s(i)
    ), forms as (
      select 'separator' as kind, p.i, f.stated from points p cross join number n
      cross join lateral (values (p.c || n.o), (n.o || p.c), ('OFFICE' || p.c || 'FIXTURE'),
        ('OFFICE' || p.c || '-' || p.c || 'FIXTURE'), ('OFF' || p.c || 'ICE-FIXTURE'),
        ('Ref' || p.c || n.o || p.c || 'x')) f(stated)
      where p.ascii = ''
      union all
      select 'letter', p.i, overlay(n.o placing p.c from pos for 1) from points p cross join number n
      cross join generate_series(1, length(n.o)) pos
      where p.ascii ~ '^[a-z]$' and p.ascii = lower(substr(n.o, pos, 1))
    ), judged as (
      select f.kind, f.i, f.stated, replace(k.office, ' ', '') = replace(k.stated, ' ', '')
        or (length(replace(k.office, ' ', '')) >= 6 and position(k.office in k.stated) > 0) as refused
      from forms f cross join lateral (
        select n.office, claim_recipient_reference_key(f.stated) as stated from number n offset 0) k
    )
    select kind, count(*)::int as judged, (count(*) filter (where refused is not true))::int as misses,
      (array_agg(to_hex(i) || ' ' || stated) filter (where refused is not true))[1:12] as examples
    from judged group by kind order by kind`;
  const [letter, separator] = rows;
  assert.deepEqual(
    rows.map(({ kind, misses, examples }) => ({ kind, misses, examples })),
    ['letter', 'separator'].map(kind => ({ kind, misses: 0, examples: null }))
  );
  // Neither class may be empty, and each separator is judged in all six forms.
  assert.ok(letter.judged > 100, String(letter.judged));
  assert.equal(separator.judged % 6, 0);
  assert.ok(separator.judged > 6_000_000, String(separator.judged));
}

export async function proveReferenceCharacters(connections: Connection) {
  const { claim, bases, command, deliver } = await sentCase(connections);
  const hiddenCharacters = ['\t', '\n', '\u0001', '\u007f', '\u0085', '\u200b', '\u202e', '\ufeff'];
  await runSequentially(hiddenCharacters, async hidden => {
    const text = `REF${hidden}77`;
    await assert.rejects(deliver(text), refusedCheck, JSON.stringify(text));
    await assert.rejects(
      command(tx => reserveWith(tx, outboundInput(claim, bases), 'claims@example.test', text)),
      refusedCheck,
      JSON.stringify(text)
    );
  });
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
  await runSequentially(blanks, async blank => {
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
  });
  await command(tx =>
    reserveWith(tx, outboundInput(claim, bases), 'Claims office\nExample street 1', 'Page 4')
  );
}
