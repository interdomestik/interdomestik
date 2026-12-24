import { claimLifecycleFieldsForStatus } from '@interdomestik/database/claim-lifecycle';
import { describe, expect, it, vi } from 'vitest';
// The harness registers the module mocks, so it loads before the module under test.
import {
  authority,
  currentClaim,
  runTransaction,
  useAssignmentHarness,
  useTransaction,
} from './assign.test-support';
import { changeClaimAssignment } from './assign';

useAssignmentHarness();

describe('changeClaimAssignment', () => {
  it.each(['user', 'member', 'agent', 'branch_manager', 'auditor', 'global_support', ''])(
    'refuses %s before reading a claim',
    async role => {
      await expect(
        changeClaimAssignment(authority(role), { claimId: 'claim', staffId: null })
      ).resolves.toEqual({ ok: false, code: 'forbidden_role' });
      expect(runTransaction).not.toHaveBeenCalled();
    }
  );

  it.each([
    { tenantId: 'another-tenant' },
    { actorId: 'another-actor' },
    { assignedById: 'another-actor' },
    { role: 'tenant_admin' },
  ])('refuses a supplied authority field before the assignment transaction: %j', async fields => {
    await expect(
      changeClaimAssignment(authority('staff'), { claimId: 'claim', ...fields })
    ).resolves.toEqual({ ok: false, code: 'invalid_input' });
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it.each(['admin', 'tenant_admin', 'super_admin'])(
    'applies the admin matrix to %s',
    async role => {
      const denySelf = await changeClaimAssignment(authority(role), {
        claimId: 'claim',
        staffId: 'actor',
      });
      expect(denySelf).toEqual({ ok: false, code: 'target_denied' });
      expect(runTransaction).not.toHaveBeenCalled();

      const draft = {
        ...currentClaim,
        ...claimLifecycleFieldsForStatus('draft'),
        staffId: 'assignee',
      };
      const tx = useTransaction({ claim: draft });
      await expect(
        changeClaimAssignment(authority(role), { claimId: 'claim', staffId: 'assignee' })
      ).resolves.toEqual({ ok: false, code: 'draft' });
      expect(tx.effects).toEqual(['no key update']);

      await expect(
        changeClaimAssignment(authority(role), { claimId: 'claim', staffId: null })
      ).resolves.toMatchObject({ ok: true, changed: true, assignment: { staffId: null } });
      expect(tx.audits).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'unassign_owner',
          actorRole: role,
          metadata: { previousStaffId: 'assignee', claimNumber: 'C-1' },
        })
      );

      useTransaction({ claim: { ...currentClaim, ...claimLifecycleFieldsForStatus('rejected') } });
      await expect(
        changeClaimAssignment(authority(role), { claimId: 'claim', staffId: null })
      ).resolves.toEqual({ ok: false, code: 'terminal' });
    }
  );

  it.each(
    (['resolved', 'rejected'] as const).flatMap(status => [
      { status, staffId: null, input: {} },
      { status, staffId: null, input: { staffId: 'assignee' } },
      { status, staffId: 'actor', input: { staffId: 'actor' } },
      { status, staffId: 'actor', input: { staffId: 'assignee' } },
      { status, staffId: 'actor', input: { staffId: null } },
    ])
  )('refuses staff on a closed claim as it refuses an admin: %j', async row => {
    const tx = useTransaction({
      claim: {
        ...currentClaim,
        ...claimLifecycleFieldsForStatus(row.status),
        staffId: row.staffId,
      },
    });
    await expect(
      changeClaimAssignment(authority('staff'), { claimId: 'claim', ...row.input })
    ).resolves.toEqual({ ok: false, code: 'terminal' });
    expect(tx.effects).toEqual(['no key update']);
  });

  it('lets staff default to self and locks claim then target', async () => {
    const tx = useTransaction({ target: 'actor' });
    const headers = new Headers({
      'x-forwarded-for': '192.0.2.2, 192.0.2.1',
      'user-agent': 'test',
    });
    await expect(
      changeClaimAssignment(authority('staff'), { claimId: 'claim' }, { requestHeaders: headers })
    ).resolves.toMatchObject({ ok: true, changed: true, assignment: { staffId: 'actor' } });
    expect(tx.effects).toEqual(['no key update', 'share', 'write', 'audit']);
    expect(tx.guard).toHaveBeenCalledWith(
      expect.objectContaining({
        sql: expect.stringMatching(
          /"staffId" is null.*"case_lifecycle_state".*"recovery_lifecycle_state"/
        ),
      })
    );
    expect(tx.audits).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'claim.assigned',
        actorId: 'actor',
        metadata: {
          previousStaffId: null,
          newStaffId: 'actor',
          ip: '192.0.2.2',
          userAgent: 'test',
        },
      })
    );
  });

  it('returns the same denial for a missing or out-of-scope claim', async () => {
    const tx = useTransaction({ claim: null });
    await expect(changeClaimAssignment(authority('staff'), { claimId: 'claim' })).resolves.toEqual({
      ok: false,
      code: 'not_found',
    });
    expect(tx.effects).toEqual(['no key update']);
  });

  it('declines a target that the locked user check cannot see', async () => {
    const tx = useTransaction({ target: null });
    await expect(
      changeClaimAssignment(authority('staff'), { claimId: 'claim', staffId: 'out-of-scope' })
    ).resolves.toEqual({ ok: false, code: 'target_denied' });
    expect(tx.effects).toEqual(['no key update', 'share']);
  });

  it('keeps an unchanged staff assignment audit-free', async () => {
    const tx = useTransaction({ claim: { ...currentClaim, staffId: 'actor' } });
    await expect(
      changeClaimAssignment(authority('staff'), { claimId: 'claim', staffId: 'actor' })
    ).resolves.toMatchObject({ ok: true, changed: false });
    expect(tx.effects).toEqual(['no key update']);
  });

  it('refreshes a repeated admin assignment after locking the staff target and audits the write', async () => {
    const tx = useTransaction({ claim: { ...currentClaim, staffId: 'assignee' } });
    await expect(
      changeClaimAssignment(authority('admin'), { claimId: 'claim', staffId: 'assignee' })
    ).resolves.toMatchObject({
      ok: true,
      changed: true,
      assignment: { staffId: 'assignee', assignedById: 'actor', assignedAt: expect.any(Date) },
    });
    expect(tx.effects).toEqual(['no key update', 'share', 'write', 'audit']);
    expect(tx.audits).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'assign_owner',
        actorId: 'actor',
        metadata: { previousStaffId: 'assignee', newStaffId: 'assignee', claimNumber: 'C-1' },
      })
    );
  });

  it('rejects a repeated admin assignment when the assignee no longer qualifies', async () => {
    const tx = useTransaction({ claim: { ...currentClaim, staffId: 'assignee' }, target: null });
    await expect(
      changeClaimAssignment(authority('admin'), { claimId: 'claim', staffId: 'assignee' })
    ).resolves.toEqual({ ok: false, code: 'target_denied' });
    expect(tx.effects).toEqual(['no key update', 'share']);
  });

  it.each(['staff', 'admin'])(
    'keeps an already-clear unassignment audit-free for %s',
    async role => {
      const tx = useTransaction();
      await expect(
        changeClaimAssignment(authority(role), { claimId: 'claim', staffId: null })
      ).resolves.toMatchObject({ ok: true, changed: false });
      expect(tx.effects).toEqual(['no key update']);
    }
  );

  it('rolls back and leaves the audit untouched on a lifecycle or owner CAS miss', async () => {
    const tx = useTransaction({ conflict: true });
    await expect(
      changeClaimAssignment(authority('admin'), { claimId: 'claim', staffId: 'assignee' })
    ).resolves.toEqual({ ok: false, code: 'conflict' });
    expect(tx.effects).toEqual(['no key update', 'share', 'write']);
    expect(tx.commits()).toBe(0);
  });

  it('rolls back an assignment whose audit insert failed', async () => {
    const tx = useTransaction({ failsAudit: true });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await expect(
        changeClaimAssignment(authority('admin'), { claimId: 'claim', staffId: 'assignee' })
      ).resolves.toEqual({ ok: false, code: 'transaction_failed' });
      expect(tx.effects).toEqual(['no key update', 'share', 'write', 'audit']);
      expect(tx.commits()).toBe(0);
      expect(log).toHaveBeenCalledWith('Claim assignment transaction failed', expect.any(Error));
    } finally {
      log.mockRestore();
    }
  });
});
