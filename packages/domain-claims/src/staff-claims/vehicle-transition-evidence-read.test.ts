import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  readAssignedVehicleCandidateDocuments,
  readAssignedVehicleTransitionEvidence,
} from './vehicle-transition-evidence';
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

describe('vehicle transition evidence reads', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.readActor.mockReturnValue(actor);
    mocks.scopedClaim.mockResolvedValue(true);
    mocks.withTenantAuthority.mockImplementation(async (_authority, work) => work(mocks));
  });

  it('reports an unverifiable proof as stale, including a row without any document', async () => {
    const [read] = rowsFor(mocks.select, [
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

  it('reads the name shown and the version compared in one scoped statement', async () => {
    const [read] = rowsFor(mocks.select, [
      { id: 'document-1', name: 'Valuation.pdf', category: 'vehicle', version },
      { id: 'document-2', name: 'Trip.pdf', category: 'travel', version },
    ]);
    expect(await readAssignedVehicleCandidateDocuments({ authority, claimId: 'claim-1' })).toEqual([
      { id: 'document-1', name: 'Valuation.pdf', version },
    ]);
    // One select produced both the name and the digest: no second read can mix two row versions.
    expect(mocks.select).toHaveBeenCalledTimes(1);
    const selected = mocks.select.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.keys(selected).sort()).toEqual(['category', 'id', 'name', 'version']);
    expect(mocks.scopedClaim).not.toHaveBeenCalled();
    expect(mocks.caseScope).toHaveBeenCalledExactlyOnceWith(actor, 'claim-1');
    expect(read.joins[0]).toHaveBeenCalledTimes(1);
  });
});
