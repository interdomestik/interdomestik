import { claimTransitionEvidence } from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  readAssignedVehicleDocumentVersions,
  readAssignedVehicleTransitionEvidence,
  writeVehicleTransitionEvidence,
} from './vehicle-transition-evidence';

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

type Chain = {
  joins: ReturnType<typeof vi.fn>[];
  limit: ReturnType<typeof vi.fn>;
  lock: ReturnType<typeof vi.fn>;
};
function rowsFor(...rows: unknown[][]) {
  const chains: Chain[] = [];
  for (const result of rows) {
    const lock = vi.fn().mockResolvedValue(result);
    const limit = vi.fn().mockReturnValue(Object.assign(Promise.resolve(result), { for: lock }));
    const where = vi.fn().mockReturnValue(Object.assign(Promise.resolve(result), { limit }));
    const innerJoin = vi.fn();
    const leftJoin = vi.fn();
    const from: Record<string, unknown> = { where, innerJoin, leftJoin };
    innerJoin.mockReturnValue(from);
    leftJoin.mockReturnValue(from);
    mocks.select.mockReturnValueOnce({ from: vi.fn().mockReturnValue(from) });
    chains.push({ joins: [innerJoin, leftJoin], limit, lock });
  }
  return chains;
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
    rowsFor([]);
    expect((await writeVehicleTransitionEvidence(authority, record)).success).toBe(false);
    expect(mocks.select).toHaveBeenCalledTimes(1);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('refuses a document whose version differs from the one reviewed and writes nothing', async () => {
    const [document] = rowsFor([
      { id: 'document-1', version: `document-sha256:${'d'.repeat(64)}` },
    ]);
    expect(await writeVehicleTransitionEvidence(authority, record)).toEqual({
      success: false,
      error: 'VEHICLE_EVIDENCE_REFUSED',
    });
    expect(document.lock).toHaveBeenCalledWith('share');
    expect(mocks.select).toHaveBeenCalledTimes(1);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it.each([
    ['service_consent', 'signed'],
    ['vehicle_valuation_delta', 'reviewed'],
  ])(
    'records %s as %s after locking the reviewed document version shared',
    async (kind, evidenceStatus) => {
      const [document] = rowsFor([{ id: 'document-1', version }], []);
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
      [{ id: 'document-1', version }],
      [{ id: 'proof-1', documentId: 'document-1', current: true }]
    );
    expect((await writeVehicleTransitionEvidence(authority, record)).success).toBe(true);
    rowsFor(
      [{ id: 'document-1', version }],
      [{ id: 'proof-1', documentId: 'document-2', current: true }]
    );
    expect((await writeVehicleTransitionEvidence(authority, record)).success).toBe(false);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('never replays a proof whose reviewed document version changed; it must be invalidated first', async () => {
    rowsFor(
      [{ id: 'document-1', version }],
      [{ id: 'proof-1', documentId: 'document-1', current: false }]
    );
    expect(await writeVehicleTransitionEvidence(authority, record)).toEqual({
      success: false,
      error: 'VEHICLE_EVIDENCE_REFUSED',
    });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('compares the recorded digest with the digest of the current document row, never a missing document', async () => {
    rowsFor(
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

  it('reports an unverifiable proof as stale, including a row without any document', async () => {
    const [read] = rowsFor([
      {
        id: 'proof-1',
        kind: 'service_consent',
        documentId: 'document-1',
        category: 'vehicle',
        current: true,
      },
      {
        id: 'proof-2',
        kind: 'vehicle_valuation_delta',
        documentId: 'document-2',
        category: 'Vehicle ',
        current: false,
      },
      {
        id: 'proof-3',
        kind: 'human_review',
        documentId: 'document-3',
        category: 'vehicle',
        current: true,
      },
      {
        id: 'proof-4',
        kind: 'service_consent',
        documentId: null,
        category: 'vehicle',
        current: false,
      },
      {
        id: 'proof-5',
        kind: 'service_consent',
        documentId: 'document-5',
        category: 'travel',
        current: true,
      },
    ]);
    expect(await readAssignedVehicleTransitionEvidence({ authority, claimId: 'claim-1' })).toEqual([
      { id: 'proof-1', kind: 'service_consent', documentId: 'document-1', stale: false },
      { id: 'proof-2', kind: 'vehicle_valuation_delta', documentId: 'document-2', stale: true },
      { id: 'proof-4', kind: 'service_consent', documentId: null, stale: true },
    ]);
    // Assignment, branch, submitted-claim and vehicle predicates ride in the evidence statement.
    expect(mocks.scopedClaim).not.toHaveBeenCalled();
    expect(mocks.select).toHaveBeenCalledTimes(1);
    expect(mocks.caseScope).toHaveBeenCalledExactlyOnceWith(actor, 'claim-1');
    expect(read.joins[0]).toHaveBeenCalledTimes(1);
  });

  it('reads the document versions through the same single-statement case scope', async () => {
    const [read] = rowsFor([
      { id: 'document-1', category: 'vehicle', version },
      { id: 'document-2', category: 'travel', version },
    ]);
    expect(
      await readAssignedVehicleDocumentVersions({
        authority,
        claimId: 'claim-1',
        documentIds: ['document-1', 'document-2'],
      })
    ).toEqual({ 'document-1': version });
    expect(mocks.scopedClaim).not.toHaveBeenCalled();
    expect(mocks.caseScope).toHaveBeenCalledExactlyOnceWith(actor, 'claim-1');
    expect(read.joins[0]).toHaveBeenCalledTimes(1);
    expect(
      await readAssignedVehicleDocumentVersions({ authority, claimId: 'claim-1', documentIds: [] })
    ).toEqual({});
  });

  it('revokes only the scoped row and leaves the audit row to the database trigger', async () => {
    rowsFor([{ id: 'proof-1', status: 'signed' }]);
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
    rowsFor([{ id: 'document-1', version }], []);
    mocks.execute.mockRejectedValueOnce(new Error('audit insert refused'));
    expect(await writeVehicleTransitionEvidence(authority, record)).toEqual({
      success: false,
      error: 'VEHICLE_EVIDENCE_WRITE_FAILED',
    });
    expect(committed).not.toHaveBeenCalled();
  });
});
