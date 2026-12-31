import {
  admitted,
  authority,
  caller,
  claimId,
  db,
  followUpInput,
  ids,
  inboundInput,
  now,
  occurredAt,
  outboundInput,
  queryWhere,
  recorded,
  tenantId,
} from './case-register.test-support';
import { recipientProofFailure } from './correspondence-recipient-proof';
import { auditLog, claimCorrespondence } from '@interdomestik/database';
import { describe, expect, it } from 'vitest';
import { recordInboundCorrespondence, setCorrespondenceFollowUp } from './correspondence';
import { listClaimCorrespondence } from './correspondence-read';

const invalid = { ok: false, code: 'invalid' };
const conflict = { ok: false, code: 'conflict' };

describe('correspondence replies, follow-ups and reads', () => {
  it('rejects duplicate received document IDs before querying the case', async () => {
    const input = { ...inboundInput, receivedDocumentIds: ['doc-a', 'doc-a'] };
    expect(await recordInboundCorrespondence(caller(), authority, input)).toEqual(invalid);
    expect(db.statements).toHaveLength(0);
  });

  it('refuses inbound bases and replies outside the case or to inbound correspondence', async () => {
    const session = caller();
    expect(await recordInboundCorrespondence(session, authority, outboundInput)).toEqual(invalid);
    db.results = [admitted, [], []];
    expect(
      await recordInboundCorrespondence(session, authority, {
        ...inboundInput,
        inReplyToId: ids.inbound,
      })
    ).toEqual(invalid);
    expect(queryWhere(2).params).toEqual([tenantId, claimId, ids.inbound, 'outbound']);
    expect(db.statements.some(item => item.kind === 'insert')).toBe(false);
  });

  it('records and replays an inbound reply using only the same-case outbound link', async () => {
    const input = { ...inboundInput, inReplyToId: ids.outbound };
    const session = caller();
    db.results = [
      admitted,
      [],
      [{ id: ids.outbound }],
      now,
      [], // unenrolled case
      [{ id: ids.inbound }],
      [], // audit row
      admitted,
      [{ ...recorded, id: ids.inbound, direction: 'inbound', inReplyToId: ids.outbound }],
    ];
    db.results.push([]); // exact-set replay lookup
    const success = { ok: true, correspondenceId: ids.inbound };
    expect(await recordInboundCorrespondence(session, authority, input)).toEqual(success);
    expect(await recordInboundCorrespondence(session, authority, input)).toEqual(success);
    const writes = db.statements.filter(item => item.kind === 'insert');
    expect(writes.map(item => item.table)).toEqual([claimCorrespondence, auditLog]); // replay: none
    expect(writes[0]?.values).toMatchObject({
      direction: 'inbound',
      inReplyToId: ids.outbound,
    });
    expect(writes[1]?.values).toEqual({
      id: expect.any(String),
      tenantId,
      actorId: 'staff-1',
      actorRole: 'staff',
      action: 'claim_correspondence.recorded',
      entityType: 'claim_correspondence',
      entityId: ids.inbound,
      metadata: { claimId, direction: 'inbound' },
    });
  });

  it('lower-cases UUID inputs so an identical upper-case retry replays', async () => {
    const outbound = 'abcdef12-1234-4234-8234-abcdefabcdef';
    const correlation = 'fedcba98-1234-4234-8234-fedcbafedcba';
    const input = {
      ...inboundInput,
      correlationId: correlation.toUpperCase(),
      inReplyToId: outbound.toUpperCase(),
    };
    const session = caller();
    db.results = [
      admitted,
      [],
      [{ id: outbound }],
      now,
      [{ enrolledAt: new Date(now[0].now), paused: false }],
      [], // seal insert
      [{ id: ids.inbound }],
      [], // audit row
      admitted,
      [
        {
          ...recorded,
          id: ids.inbound,
          correlationId: correlation,
          direction: 'inbound',
          inReplyToId: outbound,
        },
      ],
    ];
    db.results.push([]); // exact-set replay lookup
    const success = { ok: true, correspondenceId: ids.inbound };
    expect(await recordInboundCorrespondence(session, authority, input)).toEqual(success);
    expect(await recordInboundCorrespondence(session, authority, input)).toEqual(success);
    const writes = db.statements.filter(item => item.kind === 'insert');
    expect(writes).toHaveLength(3); // seal, entry, audit row
    expect(writes[0]?.values).toMatchObject({
      documentCount: 0,
      correspondenceId: expect.any(String),
    });
    expect(writes[1]?.values).toMatchObject({
      id: (writes[0]?.values as { correspondenceId: string }).correspondenceId,
    });
  });

  it('refuses a cross-case follow-up and detects a stale follow-up compare-and-set', async () => {
    const session = caller();
    db.results = [admitted, []];
    expect(await setCorrespondenceFollowUp(session, authority, followUpInput)).toEqual({
      ok: false,
      code: 'invalid_state',
    });
    expect(queryWhere(1).params).toEqual([tenantId, claimId, ids.outbound, 'outbound']);
    db.results = [admitted, [{ id: ids.outbound }], []];
    expect(await setCorrespondenceFollowUp(session, authority, followUpInput)).toEqual(conflict);
    expect(queryWhere(4).sql).toContain(
      '"claim_correspondence"."follow_up_at" is not distinct from $5::timestamptz'
    );
    expect(queryWhere(4).params).toEqual([tenantId, claimId, ids.outbound, 'outbound', null]);
    expect(db.statements.some(item => item.kind === 'insert')).toBe(false); // no audit row
  });

  it('audits a changed follow-up with ids only, and not a refused inbound reply', async () => {
    db.results = [admitted, [{ id: ids.outbound }], [{ id: ids.outbound, changed: true }], []];
    expect(await setCorrespondenceFollowUp(caller(), authority, followUpInput)).toEqual({
      ok: true,
      correspondenceId: ids.outbound,
    });
    const writes = db.statements.filter(item => ['update', 'insert'].includes(item.kind));
    expect(writes.map(item => [item.kind, item.table])).toEqual([
      ['update', claimCorrespondence],
      ['insert', auditLog],
    ]);
    expect(writes[1]?.values).toEqual({
      id: expect.any(String),
      tenantId,
      actorId: 'staff-1',
      actorRole: 'staff',
      action: 'claim_correspondence.follow_up_set',
      entityType: 'claim_correspondence',
      entityId: ids.outbound,
      metadata: { claimId },
    });
    // The database decides the change: an unchanged saved value returns changed = false.
    db.statements.length = 0;
    db.results = [admitted, [{ id: ids.outbound }], [{ id: ids.outbound, changed: false }]];
    expect(await setCorrespondenceFollowUp(caller(), authority, followUpInput)).toEqual({
      ok: true,
      correspondenceId: ids.outbound,
    });
    expect(db.statements.some(item => item.kind === 'insert')).toBe(false);
    db.statements.length = 0;
    db.results = [admitted, [], []];
    await recordInboundCorrespondence(caller(), authority, {
      ...inboundInput,
      inReplyToId: ids.inbound,
    });
    expect(db.statements.some(item => item.table === auditLog)).toBe(false);
  });

  it('leaves date alerting to the read and suppresses the replied and inbound entries', async () => {
    const base = {
      ...recorded,
      occurredAt: new Date(occurredAt),
      followUpAt: new Date(Date.now() - 60_000),
      createdAt: new Date(occurredAt),
    };
    db.results = [
      admitted,
      [{ total: 3 }],
      [
        base,
        { ...base, id: ids.recovery },
        { ...base, id: ids.inbound, direction: 'inbound', followUpAt: null },
      ],
      [{ inReplyToId: base.id }],
      [],
    ];
    const result = await listClaimCorrespondence(caller(), authority, {
      claimId,
      page: 1,
      perPage: 20,
    });
    expect(result.ok && result.entries.map(entry => [entry.answered, entry.overdue])).toEqual([
      [true, false],
      [false, true],
      [false, false],
    ]);
  });

  it('reads one bounded page of the register and the links of that page only', async () => {
    const base = { ...recorded, occurredAt: new Date(occurredAt), createdAt: new Date(occurredAt) };
    db.results = [admitted, [{ total: 45 }], [base], [], []];
    const result = await listClaimCorrespondence(caller(), authority, {
      claimId,
      page: 3,
      perPage: 20,
    });
    expect(result).toMatchObject({ ok: true, page: 3, perPage: 20, total: 45 });
    expect(db.statements[2]).toMatchObject({ limit: 20, offset: 40 });
    expect(db.statements[3]?.kind).toBe('selectDistinct');
    expect(queryWhere(3).params).toEqual([tenantId, claimId, 'inbound', recorded.id]);
    expect(queryWhere(4).params).toEqual([tenantId, claimId, recorded.id]);
    expect(
      await listClaimCorrespondence(caller(), authority, { claimId, page: 1, perPage: 51 })
    ).toEqual({ ok: false, code: 'invalid' });
  });
});

it.each([
  ['P1206', 'Assigned staff required for recipient proof', { ok: false, code: 'forbidden' }, false],
  [
    'P1206',
    'Assigned staff access to a dispatch proof is required',
    { ok: false, code: 'forbidden' },
    true,
  ],
  ['P1203', 'Received evidence is unavailable', { ok: false, code: 'document_invalid' }, false],
  [
    'P1203',
    'Evidence must be a received case file registered after dispatch',
    { ok: false, code: 'document_invalid' },
    false,
  ],
])(
  'classifies recipient proof guard %s (%s) without inventing a refused document',
  (code, message, expected, caseAdmitted) => {
    const cause = Object.assign(new Error(message), { code });
    const failure = recipientProofFailure(new Error('Query failed', { cause }));
    expect(failure).toEqual(expected);
    expect('caseAdmitted' in failure).toBe(caseAdmitted);
  }
);
