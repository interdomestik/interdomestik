import { admitted, authority, branchId, caller, claimId, db } from './case-register.test-support';
import { describe, expect, it } from 'vitest';
import { listRegisterCitationNames } from './correspondence-read';

const input = { claimId, documentIds: ['cited-document'] };

describe('case register citation admission', () => {
  it.each([
    {
      scenario: 'a branch manager admitted only to the summary',
      session: () => caller('branch_manager'),
    },
    {
      scenario: 'a staff member with a different access tenant',
      session: () => caller('staff', branchId, { accessTenantId: 'tenant-2' }),
    },
    {
      scenario: 'a staff session whose user differs from the registered principal',
      session: () => {
        const staff = caller();
        return { user: { ...staff.user, id: 'other-staff' } };
      },
    },
  ])('refuses $scenario before a transaction', async ({ session }) => {
    await expect(listRegisterCitationNames(session(), authority, input)).resolves.toEqual({
      ok: false,
      code: 'forbidden',
    });
    expect(db.transaction).not.toHaveBeenCalled();
    expect(db.statements).toEqual([]);
  });

  it('checks the case and looks up citations for the matching staff session', async () => {
    db.results = [admitted, []];

    await expect(listRegisterCitationNames(caller(), authority, input)).resolves.toEqual({
      ok: true,
      documents: [],
    });
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(db.statements.map(({ kind }) => kind)).toEqual(['select', 'select']);
  });
});
