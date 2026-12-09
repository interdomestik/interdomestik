import {
  actorId,
  admitted,
  authority,
  caller,
  claimId,
  db,
  ids,
  tenantId,
} from './case-register.test-support';
import { auditLog, claimAuthorities } from '@interdomestik/database';
import { describe, expect, it } from 'vitest';
import { revokeCaseAuthority } from './case-authorities';

describe('revocation audit', () => {
  it('writes one audit row with the revocation, ids only', async () => {
    db.results = [
      admitted,
      [{ id: ids.recovery, revokedBy: null }],
      [{ id: ids.recovery }],
      [], // audit row
    ];
    expect(
      await revokeCaseAuthority(caller(), authority, { claimId, authorityId: ids.recovery })
    ).toEqual({ ok: true, authorityId: ids.recovery });
    const writes = db.statements.filter(item => ['insert', 'update'].includes(item.kind));
    expect(writes.map(item => [item.kind, item.table])).toEqual([
      ['update', claimAuthorities],
      ['insert', auditLog],
    ]);
    expect(writes[1]?.values).toEqual({
      id: expect.any(String),
      tenantId,
      actorId,
      actorRole: 'staff',
      action: 'claim_authority.revoked',
      entityType: 'claim_authority',
      entityId: ids.recovery,
      metadata: { claimId },
    });
  });

  it('writes no audit row when the case is refused or the authority is off-case', async () => {
    db.results = [[]];
    expect(
      await revokeCaseAuthority(caller(), authority, { claimId, authorityId: ids.recovery })
    ).toMatchObject({ ok: false });
    db.results = [admitted, []];
    await revokeCaseAuthority(caller(), authority, { claimId, authorityId: ids.recovery });
    expect(db.statements.some(item => item.kind === 'insert')).toBe(false);
  });
});
