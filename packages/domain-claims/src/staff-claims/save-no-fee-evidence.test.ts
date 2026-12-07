import {
  auditLog,
  claimRecoveryNoFeeEvidence,
  claims,
  type TenantTransaction,
} from '@interdomestik/database';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { readNoFeeEvidenceForAssignedStaff, saveNoFeeEvidenceCore } from './save-no-fee-evidence';
import { NO_FEE_EVIDENCE_REASON_CODES } from './types';

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: vi.fn(),
}));
vi.mock('@interdomestik/domain-communications/server-error', () => ({
  reportServerError: vi.fn(),
}));

const runTransaction = vi.mocked(withTenantAuthority);
const pg = new PgDialect();
type Where = Parameters<typeof pg.sqlToQuery>[0];
const documentedAt = new Date('2026-12-01T10:00:00.000Z');
const assignedClaim = {
  id: 'claim-1',
  tenantId: 'tenant-1',
  branchId: 'branch-a',
  staffId: 'staff-1',
};

function staff(options: { tenantId?: string; branchId?: string | null; role?: string } = {}) {
  return mintTestTenantAuthority(options.tenantId ?? 'tenant-1', {
    userId: 'staff-1',
    role: options.role ?? 'staff',
    branchId: options.branchId === undefined ? 'branch-a' : options.branchId,
  });
}

/** A fake tenant transaction: effects are staged and become committed only if the body resolves. */
function useTransaction(
  options: {
    claim?: typeof assignedClaim | null;
    previous?: string | null;
    failsAudit?: boolean;
    readBack?: { reasonCode: string; documentedAt: Date } | null;
  } = {}
) {
  const effects: string[] = [];
  const committed: string[] = [];
  const claimWheres: ReturnType<typeof pg.sqlToQuery>[] = [];
  const upserts: Array<{ values: Record<string, unknown>; conflict: { set: object } }> = [];
  const audits: Array<Record<string, unknown>> = [];
  let selectedColumns: string[] = [];

  const lockable = (table: unknown) => (where: Where) => ({
    for: (strength: string) => ({
      limit: () => {
        const query = pg.sqlToQuery(where);
        if (table === claims) {
          claimWheres.push(query);
          effects.push(`lock:claim:${strength}`);
          const row = options.claim === undefined ? assignedClaim : options.claim;
          return Promise.resolve(row ? [row] : []);
        }
        expect(table).toBe(claimRecoveryNoFeeEvidence);
        expect(query.params).toContain('tenant-1');
        effects.push(`lock:no-fee:${strength}`);
        return Promise.resolve(options.previous ? [{ reasonCode: options.previous }] : []);
      },
    }),
  });

  const tx = {
    select: vi.fn((columns: Record<string, unknown>) => {
      selectedColumns = Object.keys(columns);
      return {
        from: (table: unknown) => ({
          where: lockable(table),
          innerJoin: (joined: unknown) => {
            expect(joined).toBe(claims);
            return {
              where: (where: Where) => ({
                limit: () => {
                  claimWheres.push(pg.sqlToQuery(where));
                  effects.push('read');
                  const row = options.readBack === undefined ? null : options.readBack;
                  return Promise.resolve(row ? [{ ...row, reason: 'hidden', id: 'x' }] : []);
                },
              }),
            };
          },
        }),
      };
    }),
    insert: vi.fn((table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        if (table === auditLog) {
          effects.push('audit');
          audits.push(values);
          return options.failsAudit
            ? Promise.reject(new Error('audit insert failed'))
            : Promise.resolve();
        }
        expect(table).toBe(claimRecoveryNoFeeEvidence);
        return {
          onConflictDoUpdate: (conflict: { set: object }) => ({
            returning: () => {
              effects.push('upsert');
              upserts.push({ values, conflict });
              return Promise.resolve([{ reasonCode: values.reasonCode, documentedAt }]);
            },
          }),
        };
      },
    })),
  };

  runTransaction.mockImplementation(async (_authority, execute) => {
    const result = await execute(tx as unknown as TenantTransaction);
    committed.push(...effects);
    return result;
  });
  return {
    effects,
    committed,
    claimWheres,
    upserts,
    audits,
    selectedColumns: () => selectedColumns,
  };
}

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
    expect(claimWhere.sql).toContain('"staff_id" = $');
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
    expect(where.sql).toContain('"staff_id" = $');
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
