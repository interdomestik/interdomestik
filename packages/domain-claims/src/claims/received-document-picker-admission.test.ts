import { admitted, authority, caller, claimId, db, queryWhere } from './case-register.test-support';
import { describe, expect, it } from 'vitest';
import { listReceivedDocumentOptions } from './received-document-picker';

describe('received document picker admission', () => {
  it('refuses a staff session whose branch no longer matches its authority', async () => {
    const staff = caller();
    const movedStaff = { user: { ...staff.user, branchId: 'other-branch' } };

    await expect(listReceivedDocumentOptions(movedStaff, authority, { claimId })).resolves.toEqual({
      ok: false,
      code: 'forbidden',
    });
    expect(db.transaction).not.toHaveBeenCalled();
    expect(db.statements).toEqual([]);
  });

  it('rejects an out-of-contract cursor before locking the case for an admitted staff session', async () => {
    await expect(
      listReceivedDocumentOptions(caller(), authority, { claimId, after: 'd'.repeat(129) })
    ).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(db.transaction).not.toHaveBeenCalled();
    expect(db.statements).toEqual([]);
  });

  it('binds a cursor at the length limit to the document lookup', async () => {
    const after = 'd'.repeat(128);
    db.results = [admitted, []];

    await expect(
      listReceivedDocumentOptions(caller(), authority, { claimId, after })
    ).resolves.toEqual({ ok: true, documents: [], nextCursor: undefined });
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(db.statements.map(({ kind }) => kind)).toEqual(['select', 'select']);
    expect(queryWhere(1).sql).toContain('"claim_documents"."id" >');
    expect(queryWhere(1).params).toContain(after);
  });
});
