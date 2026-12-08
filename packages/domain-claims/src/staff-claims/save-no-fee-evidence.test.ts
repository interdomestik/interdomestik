import {
  assignedClaim,
  documentedAt,
  runTransaction,
  staff,
  useTransaction,
} from './save-no-fee-evidence.test-support';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readNoFeeEvidenceForAssignedStaff, saveNoFeeEvidenceCore } from './save-no-fee-evidence';
import { NO_FEE_EVIDENCE_REASON_CODES } from './types';

beforeEach(() => vi.resetAllMocks());

describe('saveNoFeeEvidenceCore', () => {
  it('locks the claim, then the no-fee row, writes and audits in one transaction', async () => {
    const run = useTransaction({ previous: 'no_recovery' });

    const result = await saveNoFeeEvidenceCore(staff(), {
      claimId: 'claim-1',
      reasonCode: 'not_billable_under_recovery_scope',
    });

    expect(result).toEqual({
      ok: true,
      evidence: {
        reasonCode: 'not_billable_under_recovery_scope',
        documentedAt: '2026-12-01T10:00:00.000Z',
      },
    });
    expect(runTransaction).toHaveBeenCalledOnce();
    expect(run.committed).toEqual([
      'lock:claim:no key update',
      'lock:no-fee:update',
      'upsert',
      'audit',
    ]);
    const [claimWhere] = run.claimWheres;
    expect(claimWhere.params).toEqual(
      expect.arrayContaining(['tenant-1', 'claim-1', 'branch-a', 'staff-1'])
    );
    expect(claimWhere.sql).toContain('"staffId" = $');
    expect(run.upserts[0].values).toMatchObject({
      tenantId: 'tenant-1',
      claimId: 'claim-1',
      reasonCode: 'not_billable_under_recovery_scope',
      reason: null,
      documentedById: 'staff-1',
    });
    expect(run.upserts[0].conflict.set).toMatchObject({
      reasonCode: 'not_billable_under_recovery_scope',
      documentedById: 'staff-1',
    });
    expect(run.audits).toEqual([
      expect.objectContaining({
        tenantId: 'tenant-1',
        actorId: 'staff-1',
        actorRole: 'staff',
        action: 'claim.no_fee_evidence_saved',
        entityType: 'claim',
        entityId: 'claim-1',
        metadata: {
          reasonCode: 'not_billable_under_recovery_scope',
          previousReasonCode: 'no_recovery',
        },
      }),
    ]);
  });

  it('normalizes the claim id inside the owning command', async () => {
    const run = useTransaction();
    const result = await saveNoFeeEvidenceCore(staff(), {
      claimId: ' claim-1 ',
      reasonCode: 'no_recovery',
    });
    expect(result.ok).toBe(true);
    expect(run.claimWheres[0].params).toContain('claim-1');
    expect(run.upserts[0].values.claimId).toBe('claim-1');
  });

  it('refuses whitespace-only claim ids before the transaction', async () => {
    await expect(
      saveNoFeeEvidenceCore(staff(), { claimId: '   ', reasonCode: 'no_recovery' })
    ).resolves.toEqual({ ok: false, code: 'invalid_input' });
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it('audits every save, the first one with no previous reason', async () => {
    const run = useTransaction();
    await saveNoFeeEvidenceCore(staff(), { claimId: 'claim-1', reasonCode: 'no_recovery' });
    expect(run.audits[0]?.metadata).toEqual({
      reasonCode: 'no_recovery',
      previousReasonCode: null,
    });
  });

  it('rolls back the evidence when the audit insert fails', async () => {
    const run = useTransaction({ failsAudit: true });

    const result = await saveNoFeeEvidenceCore(staff(), {
      claimId: 'claim-1',
      reasonCode: 'no_recovery',
    });

    expect(result).toEqual({ ok: false, code: 'transaction_failed' });
    expect(run.effects).toEqual([
      'lock:claim:no key update',
      'lock:no-fee:update',
      'upsert',
      'audit',
    ]);
    expect(run.committed).toEqual([]);
  });

  it.each([
    ['another assignee', { ...assignedClaim, staffId: 'staff-2' }],
    ['an unassigned claim', { ...assignedClaim, staffId: null as unknown as string }],
    ['another branch', { ...assignedClaim, branchId: 'branch-b' }],
    ['another tenant', { ...assignedClaim, tenantId: 'tenant-2' }],
    ['another claim', { ...assignedClaim, id: 'claim-2' }],
    ['no visible claim', null],
  ])('refuses %s seen under the claim lock without a write', async (_label, claim) => {
    const run = useTransaction({ claim });

    await expect(
      saveNoFeeEvidenceCore(staff(), { claimId: 'claim-1', reasonCode: 'no_recovery' })
    ).resolves.toEqual({ ok: false, code: 'not_found' });
    expect(run.effects).toEqual(['lock:claim:no key update']);
  });

  it.each(['branch_manager', 'admin', 'tenant_admin', 'member', 'agent'])(
    'refuses a %s before any transaction',
    async role => {
      useTransaction();
      await expect(
        saveNoFeeEvidenceCore(staff({ role }), { claimId: 'claim-1', reasonCode: 'no_recovery' })
      ).resolves.toEqual({ ok: false, code: 'forbidden_role' });
      expect(runTransaction).not.toHaveBeenCalled();
    }
  );

  it.each(['tenantId', 'branchId', 'documentedById', 'reason', 'role'])(
    'rejects an injected %s before any transaction',
    async field => {
      useTransaction();
      await expect(
        saveNoFeeEvidenceCore(staff(), {
          claimId: 'claim-1',
          reasonCode: 'no_recovery',
          [field]: 'injected',
        })
      ).resolves.toEqual({ ok: false, code: 'invalid_input' });
      expect(runTransaction).not.toHaveBeenCalled();
    }
  );

  it('accepts exactly the shared reason codes', async () => {
    expect(NO_FEE_EVIDENCE_REASON_CODES).toEqual([
      'no_recovery',
      'not_billable_under_recovery_scope',
    ]);
    useTransaction();
    await expect(
      saveNoFeeEvidenceCore(staff(), { claimId: 'claim-1', reasonCode: 'other' })
    ).resolves.toEqual({ ok: false, code: 'invalid_input' });
  });
});

describe('readNoFeeEvidenceForAssignedStaff', () => {
  it('returns only the reason code and date, scoped to the assigned staff member', async () => {
    const run = useTransaction({ readBack: { reasonCode: 'no_recovery', documentedAt } });

    await expect(readNoFeeEvidenceForAssignedStaff(staff(), 'claim-1')).resolves.toEqual({
      reasonCode: 'no_recovery',
      documentedAt: '2026-12-01T10:00:00.000Z',
    });
    expect(run.selectedColumns()).toEqual(['reasonCode', 'documentedAt']);
    const [where] = run.claimWheres;
    expect(where.params).toEqual(
      expect.arrayContaining(['tenant-1', 'claim-1', 'branch-a', 'staff-1'])
    );
    expect(where.sql).toContain('"staffId" = $');
  });

  it('returns null when nothing is recorded', async () => {
    useTransaction({ readBack: null });
    await expect(readNoFeeEvidenceForAssignedStaff(staff(), 'claim-1')).resolves.toBeNull();
  });

  it('reads nothing for a non-staff authority', async () => {
    useTransaction();
    await expect(
      readNoFeeEvidenceForAssignedStaff(staff({ role: 'branch_manager' }), 'claim-1')
    ).resolves.toBeNull();
    expect(runTransaction).not.toHaveBeenCalled();
  });
});
