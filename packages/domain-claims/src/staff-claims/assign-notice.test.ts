import { describe, expect, it, vi } from 'vitest';
// The harness registers the module mocks, so it loads before the module under test.
import {
  authority,
  currentClaim,
  notifyAssigned,
  useAssignmentHarness,
  useTransaction,
} from './assign.test-support';
import { changeClaimAssignment } from './assign';

useAssignmentHarness();

describe('changeClaimAssignment assignee notice', () => {
  it('notifies a new assignee other than the actor inside the assignment transaction', async () => {
    const tx = useTransaction({ claim: { ...currentClaim, staffId: 'previous' } });
    const result = await changeClaimAssignment(authority('admin'), {
      claimId: 'claim',
      staffId: 'assignee',
    });
    expect(result).toMatchObject({ ok: true, changed: true });
    const [audit] = tx.audits.mock.calls[0] as unknown as [{ id: string }];
    expect(notifyAssigned).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      tenantId: 'tenant-1',
      claimId: 'claim',
      claimTitle: 'Car damage',
      staffId: 'assignee',
      assignmentAuditId: audit.id,
    });
    expect(tx.commits()).toBe(1);
  });

  it('keys a returning assignee notice to its own assignment even on the same clock tick', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T10:00:00.000Z'));
    try {
      const assign = async (previous: string | null, staffId: string) => {
        useTransaction({ claim: { ...currentClaim, staffId: previous }, target: staffId });
        await changeClaimAssignment(authority('admin'), { claimId: 'claim', staffId });
      };
      await assign(null, 'assignee');
      await assign('assignee', 'other');
      await assign('other', 'assignee');
      const toAssignee = notifyAssigned.mock.calls
        .map(([, args]) => args as { staffId: string; assignmentAuditId: string })
        .filter(args => args.staffId === 'assignee');
      expect(toAssignee).toHaveLength(2);
      expect(toAssignee[0].assignmentAuditId).not.toBe(toAssignee[1].assignmentAuditId);
    } finally {
      vi.useRealTimers();
    }
  });

  it('notifies a staff colleague assigned by staff', async () => {
    useTransaction();
    await changeClaimAssignment(authority('staff'), { claimId: 'claim', staffId: 'assignee' });
    expect(notifyAssigned).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({ staffId: 'assignee', tenantId: 'tenant-1' })
    );
  });

  it.each([
    { label: 'a self-assignment', role: 'staff', input: {}, claim: currentClaim },
    {
      label: 'an unchanged admin refresh',
      role: 'admin',
      input: { staffId: 'assignee' },
      claim: { ...currentClaim, staffId: 'assignee' },
    },
    {
      label: 'an unassignment',
      role: 'admin',
      input: { staffId: null },
      claim: { ...currentClaim, staffId: 'assignee' },
    },
  ])('sends no assignment notice for $label', async ({ role, input, claim }) => {
    useTransaction({ claim, target: 'actor' });
    await changeClaimAssignment(authority(role), { claimId: 'claim', ...input });
    expect(notifyAssigned).not.toHaveBeenCalled();
  });

  it('rolls back the assignment when its notice cannot be written', async () => {
    const tx = useTransaction();
    notifyAssigned.mockRejectedValueOnce(new Error('notification insert failed'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await expect(
        changeClaimAssignment(authority('admin'), { claimId: 'claim', staffId: 'assignee' })
      ).resolves.toEqual({ ok: false, code: 'transaction_failed' });
      expect(tx.commits()).toBe(0);
    } finally {
      log.mockRestore();
    }
  });
});
