import { auditLog, claimTransitionEvidence } from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  readAssignedVehicleTransitionEvidence,
  writeVehicleTransitionEvidence,
} from './vehicle-transition-evidence';

const mocks = vi.hoisted(() => ({
  withTenantAuthority: vi.fn(),
  readActor: vi.fn(),
  scopedClaim: vi.fn(),
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  execute: vi.fn(),
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.withTenantAuthority,
}));
vi.mock('@interdomestik/database/free-start-drafts', () => ({
  withPrincipalTenantContext: mocks.withTenantAuthority,
}));
vi.mock('./vehicle-transition-evidence-scope', () => ({
  readVehicleEvidenceAuthority: mocks.readActor,
  scopedVehicleCase: mocks.scopedClaim,
}));

const authority = {} as TenantAuthority;
const actor = {
  tenantId: 'home',
  principal: { userId: 'staff-1', role: 'staff', branchId: 'branch-1' },
};
const record = {
  action: 'record',
  claimId: 'claim-1',
  kind: 'service_consent',
  documentId: 'document-1',
  attested: true,
};
const revoke = { action: 'invalidate', claimId: 'claim-1', evidenceId: 'proof-1' };

function rowsFor(...rows: unknown[][]) {
  for (const result of rows) {
    const where = vi
      .fn()
      .mockReturnValue(
        Object.assign(Promise.resolve(result), { limit: vi.fn().mockResolvedValue(result) })
      );
    mocks.select.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({ where, leftJoin: vi.fn().mockReturnValue({ where }) }),
    });
  }
}

function writeReturning(...rows: unknown[][]) {
  const recorded = rows.map(result =>
    vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue(result),
    })
  );
  for (const values of recorded) mocks.insert.mockReturnValueOnce({ values });
  return recorded;
}

describe('vehicle transition evidence lifecycle', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.readActor.mockReturnValue(actor);
    mocks.scopedClaim.mockResolvedValue(true);
    mocks.withTenantAuthority.mockImplementation(async (_authority, work) => work(mocks));
  });

  it('requires the signed-in principal and refuses payload attempts before opening a transaction', async () => {
    expect(
      await writeVehicleTransitionEvidence(authority, { ...record, tenantId: 'foreign' })
    ).toEqual({ success: false, error: 'VEHICLE_EVIDENCE_REFUSED' });
    mocks.readActor.mockReturnValue(null);
    expect(await writeVehicleTransitionEvidence(authority, record)).toEqual({
      success: false,
      error: 'VEHICLE_EVIDENCE_REFUSED',
    });
    expect(mocks.withTenantAuthority).not.toHaveBeenCalled();
  });

  it('locks the assigned vehicle claim and stops before touching evidence when it is out of scope', async () => {
    mocks.scopedClaim.mockResolvedValue(false);
    expect((await writeVehicleTransitionEvidence(authority, record)).success).toBe(false);
    expect(mocks.scopedClaim).toHaveBeenCalledExactlyOnceWith(mocks, actor, 'claim-1', true);
    expect(mocks.select).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('refuses an unavailable document without reading or writing proof rows', async () => {
    rowsFor([]);
    expect((await writeVehicleTransitionEvidence(authority, record)).success).toBe(false);
    expect(mocks.select).toHaveBeenCalledTimes(1);
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it.each([
    ['service_consent', 'signed'],
    ['vehicle_valuation_delta', 'reviewed'],
  ])('records %s as %s and audits the same transaction', async (kind, evidenceStatus) => {
    rowsFor([{ id: 'document-1' }], []);
    mocks.execute.mockResolvedValueOnce([{ id: 'proof-1' }]);
    const [audit] = writeReturning([{ id: 'audit-1' }]);
    expect(await writeVehicleTransitionEvidence(authority, { ...record, kind })).toEqual({
      success: true,
      data: { claimId: 'claim-1', evidenceId: 'proof-1' },
    });
    expect(mocks.insert.mock.calls).toEqual([[auditLog]]);
    const evidenceWrite = new PgDialect().sqlToQuery(mocks.execute.mock.calls[0][0]);
    expect(evidenceWrite.sql).toContain(
      '(id, tenant_id, claim_id, source_document_id, evidence_type, evidence_status, recorded_by_id)'
    );
    expect(evidenceWrite.params).toEqual([
      expect.any(String),
      'home',
      'claim-1',
      'document-1',
      kind,
      evidenceStatus,
      'staff-1',
    ]);
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'home',
        actorId: 'staff-1',
        entityId: 'claim-1',
        action: 'claim.vehicle_transition_evidence_recorded',
        metadata: { evidenceId: 'proof-1', kind },
      })
    );
    expect(mocks.withTenantAuthority).toHaveBeenCalledTimes(1);
  });

  it('replays the same witness without a second audit and refuses a competing witness', async () => {
    rowsFor([{ id: 'document-1' }], [{ id: 'proof-1', documentId: 'document-1', current: true }]);
    expect((await writeVehicleTransitionEvidence(authority, record)).success).toBe(true);
    rowsFor([{ id: 'document-1' }], [{ id: 'proof-1', documentId: 'document-2', current: true }]);
    expect((await writeVehicleTransitionEvidence(authority, record)).success).toBe(false);
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('never replays a proof whose reviewed document version changed; it must be invalidated first', async () => {
    rowsFor([{ id: 'document-1' }], [{ id: 'proof-1', documentId: 'document-1', current: false }]);
    expect(await writeVehicleTransitionEvidence(authority, record)).toEqual({
      success: false,
      error: 'VEHICLE_EVIDENCE_REFUSED',
    });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('compares the recorded digest with the digest of the current document row', async () => {
    rowsFor([{ id: 'document-1' }], [{ id: 'proof-1', documentId: 'document-1', current: true }]);
    await writeVehicleTransitionEvidence(authority, record);
    const select = mocks.select.mock.calls[1][0].current;
    const rendered = new PgDialect().sqlToQuery(select).sql;
    expect(rendered).toContain(
      `"claim_transition_evidence"."reference_id" is not distinct from ('document-sha256:' || encode(sha256(convert_to(jsonb_build_array(`
    );
    for (const column of [
      'id',
      'tenant_id',
      'claim_id',
      'bucket',
      'file_path',
      'file_type',
      'file_size',
      'name',
      'classification',
      'uploaded_by',
      'created_at',
    ])
      expect(rendered).toContain(`"claim_documents"."${column}"`);
  });

  it('reports a proof as stale when its document changed after review', async () => {
    rowsFor([
      { id: 'proof-1', kind: 'service_consent', documentId: 'document-1', current: true },
      { id: 'proof-2', kind: 'vehicle_valuation_delta', documentId: 'document-2', current: false },
      { id: 'proof-3', kind: 'human_review', documentId: 'document-3', current: true },
    ]);
    expect(await readAssignedVehicleTransitionEvidence({ authority, claimId: 'claim-1' })).toEqual([
      { id: 'proof-1', kind: 'service_consent', documentId: 'document-1', stale: false },
      { id: 'proof-2', kind: 'vehicle_valuation_delta', documentId: 'document-2', stale: true },
    ]);
  });

  it('revokes only the scoped row and audits before returning success', async () => {
    rowsFor([{ id: 'proof-1', status: 'signed' }]);
    const set = vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue([{ id: 'proof-1' }]) }),
    });
    mocks.update.mockReturnValue({ set });
    const [audit] = writeReturning([{ id: 'audit-1' }]);
    expect((await writeVehicleTransitionEvidence(authority, revoke)).success).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith(claimTransitionEvidence);
    expect(set).toHaveBeenCalledWith({ evidenceStatus: 'revoked', updatedAt: expect.any(Date) });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'claim.vehicle_transition_evidence_revoked',
        metadata: { evidenceId: 'proof-1' },
      })
    );
  });

  it('propagates the audit failure through the transaction instead of reporting a commit', async () => {
    const committed = vi.fn();
    mocks.withTenantAuthority.mockImplementation(async (_authority, work) => {
      const result = await work(mocks);
      committed();
      return result;
    });
    rowsFor([{ id: 'document-1' }], []);
    mocks.execute.mockResolvedValueOnce([{ id: 'proof-1' }]);
    writeReturning([]);
    expect(await writeVehicleTransitionEvidence(authority, record)).toEqual({
      success: false,
      error: 'VEHICLE_EVIDENCE_WRITE_FAILED',
    });
    expect(committed).not.toHaveBeenCalled();
  });
});
