import { claimDocuments, claimTransitionEvidence } from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { writeVehicleTransitionEvidence } from './vehicle-transition-evidence';
import { rowsFor } from './vehicle-transition-evidence.test-support';

const mocks = vi.hoisted(() => ({
  withTenantAuthority: vi.fn(),
  readActor: vi.fn(),
  scopedClaim: vi.fn(),
  caseScope: vi.fn(),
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
  vehicleCaseScope: mocks.caseScope,
}));

const authority = {} as TenantAuthority;
const actor = {
  tenantId: 'home',
  principal: { userId: 'staff-1', role: 'staff', branchId: 'branch-1' },
};
const version = `document-sha256:${'c'.repeat(64)}`;
const record = {
  action: 'record',
  claimId: 'claim-1',
  kind: 'service_consent',
  documentId: 'document-1',
  documentVersion: version,
  attested: true,
};
const revoke = { action: 'invalidate', claimId: 'claim-1', evidenceId: 'proof-1' };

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

  it('refuses an attestation without the version the staff member was shown', async () => {
    const { documentVersion: _omitted, ...withoutVersion } = record;
    expect(await writeVehicleTransitionEvidence(authority, withoutVersion)).toEqual({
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
    rowsFor(mocks.select, [], []);
    const result = await writeVehicleTransitionEvidence(authority, record);
    expect(result).toEqual({ success: false, error: 'VEHICLE_EVIDENCE_REFUSED' });
    expect(result).toHaveProperty('refusedDocumentId', record.documentId);
    expect(mocks.select).toHaveBeenCalledTimes(2);
    expect(mocks.select).toHaveBeenNthCalledWith(2, { id: claimDocuments.id });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('refuses a document whose version differs from the one reviewed and writes nothing', async () => {
    const [document] = rowsFor(
      mocks.select,
      [{ id: 'document-1', version: `document-sha256:${'d'.repeat(64)}` }],
      [{ id: 'document-1' }]
    );
    const result = await writeVehicleTransitionEvidence(authority, record);
    expect(result).toEqual({ success: false, error: 'VEHICLE_EVIDENCE_REFUSED' });
    expect(result).not.toHaveProperty('refusedDocumentId');
    expect(document.lock).toHaveBeenCalledWith('share');
    expect(mocks.select).toHaveBeenCalledTimes(2);
    expect(mocks.select).toHaveBeenNthCalledWith(2, { id: claimDocuments.id });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('keeps the refusal when the document lookup fails', async () => {
    rowsFor(mocks.select, []);
    mocks.select.mockImplementationOnce(() => {
      throw new Error('document lookup unavailable');
    });
    const result = await writeVehicleTransitionEvidence(authority, record);
    expect(result).toEqual({ success: false, error: 'VEHICLE_EVIDENCE_REFUSED' });
    expect(result).not.toHaveProperty('refusedDocumentId');
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it.each([
    ['service_consent', 'signed'],
    ['vehicle_valuation_delta', 'reviewed'],
  ])(
    'records %s as %s after locking the reviewed document version shared',
    async (kind, evidenceStatus) => {
      const [document] = rowsFor(mocks.select, [{ id: 'document-1', version }], []);
      mocks.execute.mockResolvedValueOnce([{ id: 'proof-1' }]);
      expect(await writeVehicleTransitionEvidence(authority, { ...record, kind })).toEqual({
        success: true,
        data: { claimId: 'claim-1', evidenceId: 'proof-1' },
      });
      expect(document.lock).toHaveBeenCalledExactlyOnceWith('share');
      // The database trigger writes the audit row in the evidence statement itself.
      expect(mocks.insert).not.toHaveBeenCalled();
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
      expect(mocks.withTenantAuthority).toHaveBeenCalledTimes(1);
    }
  );

  it('replays the same witness at the same version and refuses a competing witness', async () => {
    rowsFor(
      mocks.select,
      [{ id: 'document-1', version }],
      [{ id: 'proof-1', documentId: 'document-1', current: true }]
    );
    expect((await writeVehicleTransitionEvidence(authority, record)).success).toBe(true);
    rowsFor(
      mocks.select,
      [{ id: 'document-1', version }],
      [{ id: 'proof-1', documentId: 'document-2', current: true }],
      [{ id: 'document-1' }]
    );
    expect((await writeVehicleTransitionEvidence(authority, record)).success).toBe(false);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('never replays a proof whose reviewed document version changed; it must be invalidated first', async () => {
    rowsFor(
      mocks.select,
      [{ id: 'document-1', version }],
      [{ id: 'proof-1', documentId: 'document-1', current: false }],
      [{ id: 'document-1' }]
    );
    expect(await writeVehicleTransitionEvidence(authority, record)).toEqual({
      success: false,
      error: 'VEHICLE_EVIDENCE_REFUSED',
    });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('compares the recorded digest with the digest of the current document row, never a missing document', async () => {
    rowsFor(
      mocks.select,
      [{ id: 'document-1', version }],
      [{ id: 'proof-1', documentId: 'document-1', current: true }]
    );
    await writeVehicleTransitionEvidence(authority, record);
    const select = mocks.select.mock.calls[1][0].current;
    const rendered = new PgDialect().sqlToQuery(select).sql;
    expect(rendered).toContain(
      `"claim_documents"."id" is not null and "claim_transition_evidence"."reference_id" = ('document-sha256:' || encode(sha256(convert_to(jsonb_build_array(`
    );
    expect(rendered).not.toContain('is not distinct from');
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

  it('revokes only the scoped row and leaves the audit row to the database trigger', async () => {
    rowsFor(mocks.select, [{ id: 'proof-1', status: 'signed' }]);
    const set = vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue([{ id: 'proof-1' }]) }),
    });
    mocks.update.mockReturnValue({ set });
    expect((await writeVehicleTransitionEvidence(authority, revoke)).success).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith(claimTransitionEvidence);
    // The runtime role holds no UPDATE(updated_at) privilege; the trigger sets the timestamp.
    expect(set).toHaveBeenCalledExactlyOnceWith({ evidenceStatus: 'revoked' });
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('propagates a database failure (including the trigger audit) instead of reporting a commit', async () => {
    const committed = vi.fn();
    mocks.withTenantAuthority.mockImplementation(async (_authority, work) => {
      const result = await work(mocks);
      committed();
      return result;
    });
    rowsFor(mocks.select, [{ id: 'document-1', version }], []);
    mocks.execute.mockRejectedValueOnce(new Error('audit insert refused'));
    expect(await writeVehicleTransitionEvidence(authority, record)).toEqual({
      success: false,
      error: 'VEHICLE_EVIDENCE_WRITE_FAILED',
    });
    expect(committed).not.toHaveBeenCalled();
  });
});
