import {
  actorId,
  authority,
  caller,
  claimId,
  db,
  grantInput,
  ids,
  now,
  occurredAt,
  queryWhere,
  tenantId,
  admitted,
} from './case-register.test-support';
import { auditLog, claimAuthorities } from '@interdomestik/database';
import { describe, expect, it } from 'vitest';
import { recordCaseAuthority } from './case-authorities';

const document = {
  id: 'document-1',
  bucket: 'claim-evidence',
  filePath: 'pii/tenants/tenant-1/claims/claim-1/document-1.pdf',
};
const conflict = { ok: false, code: 'conflict' };

describe('explicit re-grant after revocation', () => {
  const revokedAt = new Date('2026-02-01T10:00:00.000Z');
  const priorId = ids.representation;
  const inserted = (table: unknown) =>
    db.statements.filter(item => item.kind === 'insert' && item.table === table);

  it.each([
    ['an active authority', [{ id: priorId, revokedAt: null }]],
    ['an expired authority that was never revoked', [{ id: priorId, revokedAt: null }]],
    [
      'a revoked row beside an unrevoked one',
      [
        { id: ids.recovery, revokedAt },
        { id: priorId, revokedAt: null },
      ],
    ],
  ])('answers conflict for %s of the same kind and writes nothing', async (_name, rows) => {
    db.results = [admitted, [], rows];
    expect(await recordCaseAuthority(caller(), authority, grantInput)).toEqual(conflict);
    expect(db.statements.some(item => item.kind === 'insert')).toBe(false);
    expect(queryWhere(2).params).toEqual([tenantId, claimId, 'recovery_agreement']);
  });

  it('records a new row and its audit row once every earlier row of the kind is revoked', async () => {
    db.results = [
      admitted,
      [],
      [{ id: priorId, revokedAt }],
      [document],
      [{ eligible: true }],
      now,
      [{ id: ids.recovery }],
      [{ id: 'audit-1' }],
    ];
    expect(await recordCaseAuthority(caller(), authority, grantInput)).toEqual({
      ok: true,
      authorityId: ids.recovery,
    });
    const writes = db.statements.filter(item => item.kind === 'insert');
    expect(writes.map(item => item.table)).toEqual([claimAuthorities, auditLog]);
    expect(db.statements.some(item => item.kind === 'update')).toBe(false);
    expect(writes[0]?.values).toMatchObject({
      correlationId: ids.correlation,
      kind: 'recovery_agreement',
      recordedByStaffId: actorId,
    });
    expect(writes[1]?.values).toMatchObject({
      tenantId,
      actorId,
      actorRole: 'staff',
      action: 'claim.case_authority_regranted',
      entityType: 'claim',
      entityId: claimId,
      metadata: {
        authorityId: ids.recovery,
        kind: 'recovery_agreement',
        replacedAuthorityIds: [priorId],
      },
    });
    expect(inserted(claimAuthorities)).toHaveLength(1);
  });

  it('writes no audit row for a first grant', async () => {
    db.results = [admitted, [], [], [document], [{ eligible: true }], now, [{ id: ids.recovery }]];
    expect(await recordCaseAuthority(caller(), authority, grantInput)).toEqual({
      ok: true,
      authorityId: ids.recovery,
    });
    expect(inserted(auditLog)).toHaveLength(0);
  });

  it('fails the whole transaction when the audit row is not persisted', async () => {
    db.results = [
      admitted,
      [],
      [{ id: priorId, revokedAt }],
      [document],
      [{ eligible: true }],
      now,
      [{ id: ids.recovery }],
      [],
    ];
    await expect(recordCaseAuthority(caller(), authority, grantInput)).rejects.toThrow(
      'audit row was not persisted'
    );
  });

  it('replays the new grant by correlation id without a second row or audit row', async () => {
    const existing = {
      ...grantInput,
      id: ids.recovery,
      grantedAt: new Date(occurredAt),
      expiresAt: null,
      jurisdictionCountryCode: null,
      purpose: null,
      recordedByStaffId: actorId,
    };
    db.results = [admitted, [existing]];
    expect(await recordCaseAuthority(caller(), authority, grantInput)).toEqual({
      ok: true,
      authorityId: ids.recovery,
    });
    expect(db.statements.some(item => item.kind === 'insert')).toBe(false);
  });

  it('maps a lost race on the partial unique index to conflict', async () => {
    db.transaction.mockRejectedValueOnce({
      code: '23505',
      constraint_name: 'claim_authorities_claim_kind_uq',
    });
    expect(await recordCaseAuthority(caller(), authority, grantInput)).toEqual(conflict);
  });
});
