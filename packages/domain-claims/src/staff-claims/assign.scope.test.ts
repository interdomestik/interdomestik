import { describe, expect, it } from 'vitest';
import {
  authority,
  currentClaim,
  notifyAssigned,
  useAssignmentHarness,
  useTransaction,
} from './assign.test-support';
import { changeClaimAssignment } from './assign';

useAssignmentHarness();

describe('staff assignment scope (order #112.5b)', () => {
  const ownCase = { ...currentClaim, staffId: 'actor' };

  it('lets staff take over an unassigned case', async () => {
    const tx = useTransaction({ target: 'actor' });
    await expect(
      changeClaimAssignment(authority('staff'), { claimId: 'claim', staffId: 'actor' })
    ).resolves.toMatchObject({ ok: true, changed: true, assignment: { staffId: 'actor' } });
    expect(tx.effects).toEqual(['no key update', 'share', 'write', 'audit']);
  });

  it('lets the assignee hand the case over to a staff member and audits it', async () => {
    const tx = useTransaction({ claim: ownCase, target: 'colleague' });
    await expect(
      changeClaimAssignment(authority('staff'), { claimId: 'claim', staffId: 'colleague' })
    ).resolves.toMatchObject({ ok: true, changed: true, assignment: { staffId: 'colleague' } });
    expect(tx.effects).toEqual(['no key update', 'share', 'write', 'audit']);
    expect(tx.audits).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'claim.assigned',
        metadata: expect.objectContaining({ previousStaffId: 'actor', newStaffId: 'colleague' }),
      })
    );
    expect(notifyAssigned).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({ tenantId: 'tenant-1', claimId: 'claim', staffId: 'colleague' })
    );
  });

  it('lets the assignee unassign their own case', async () => {
    const tx = useTransaction({ claim: ownCase });
    await expect(
      changeClaimAssignment(authority('staff'), { claimId: 'claim', staffId: null })
    ).resolves.toMatchObject({ ok: true, changed: true, assignment: { staffId: null } });
    expect(tx.effects).toEqual(['no key update', 'write', 'audit']);
    expect(tx.audits).toHaveBeenCalledWith(expect.objectContaining({ action: 'claim.unassigned' }));
  });

  it.each([{ staffId: 'actor' }, { staffId: 'other' }, { staffId: null }])(
    "reads a colleague's assigned case as not found, with no write or audit: %j",
    async input => {
      // The scope is in the locked read, so the database returns no row for a colleague's case.
      const tx = useTransaction({ claim: null });
      await expect(
        changeClaimAssignment(authority('staff'), { claimId: 'claim', ...input })
      ).resolves.toEqual({ ok: false, code: 'not_found' });
      expect(tx.effects).toEqual(['no key update']);
      expect(tx.writes).not.toHaveBeenCalled();
      expect(tx.audits).not.toHaveBeenCalled();
      expect(notifyAssigned).not.toHaveBeenCalled();
      const [read] = tx.claimReads;
      expect(read.sql).toMatch(/"staffId" = \$\d+ or .*"staffId" is null|"staffId" is null or/);
      expect(read.params).toContain('actor');
    }
  );

  it("lets the office lead reassign a colleague's case without the staff scope", async () => {
    const tx = useTransaction({ claim: { ...currentClaim, staffId: 'colleague' } });
    await expect(
      changeClaimAssignment(authority('tenant_admin'), { claimId: 'claim', staffId: 'other' })
    ).resolves.toMatchObject({ ok: true, changed: true, assignment: { staffId: 'other' } });
    expect(tx.claimReads[0].params).not.toContain('actor');
  });
});
