import type * as Database from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import type { StaffQueueOptions } from '@interdomestik/domain-claims';
import { beforeAll, describe, expect, it } from 'vitest';

import { CASE_MARKER, type Actor, type PilotRoles } from './pilot-role-matrix.fixture';

type QueueProofContext = {
  database: typeof Database;
  readers: {
    signIn: (actor: Actor) => { authority: TenantAuthority; session: StaffQueueOptions['session'] };
  };
};

export function registerStaffQueueDraftProof(f: PilotRoles, getContext: () => QueueProofContext) {
  describe('staff queue draft visibility', () => {
    const draftTitle = `${CASE_MARKER} title draft`;
    const submittedId = f.cases.submitted.claimId;
    const draftId = f.cases.draft.claimId;

    beforeAll(async () => {
      const { database } = getContext();
      const { claims, dbAdmin, inArray } = database;
      const rows = await dbAdmin
        .select({
          id: claims.id,
          status: claims.caseLifecycleState,
          tenantId: claims.tenantId,
          branchId: claims.branchId,
          staffId: claims.staffId,
          userId: claims.userId,
          title: claims.title,
        })
        .from(claims)
        .where(inArray(claims.id, [draftId, submittedId]))
        .orderBy(claims.id);
      const scope = {
        tenantId: f.home,
        branchId: f.branch.own,
        staffId: f.actors.staff.id,
        userId: f.actors.employee.id,
      };
      expect(rows).toEqual([
        { ...scope, id: draftId, status: 'draft', title: draftTitle },
        { ...scope, id: submittedId, status: 'submitted', title: `${CASE_MARKER} title submitted` },
      ]);
    });

    // Removing the actionable lifecycle predicate at staff-claims-list-filters.ts:48 admits drafts.
    it('excludes drafts from the ordinary list and its total before pagination', async () => {
      const { readers } = getContext();
      const { countStaffClaims, getStaffClaimsList } = await import('@interdomestik/domain-claims');
      const { authority } = readers.signIn(f.actors.staff);
      const filters = { authority, assignment: 'mine', search: CASE_MARKER } as const;
      const draftFilters = { ...filters, search: draftTitle };

      const sharedRows = await getStaffClaimsList({ ...filters, limit: 1 });
      expect(sharedRows?.map(({ id }) => id)).toEqual([submittedId]);
      expect(await countStaffClaims(filters)).toBe(1);
      expect(await getStaffClaimsList({ ...draftFilters, limit: 1 })).toEqual([]);
      expect(await countStaffClaims(draftFilters)).toBe(0);
    });

    // Removing scopedWhere at staff-claims-queue-read.ts:105 admits drafts to the grouped totals.
    it('excludes drafts from grouped queue rows and counts', async () => {
      const { readers } = getContext();
      const { getStaffClaimsList } = await import('@interdomestik/domain-claims');
      const { authority, session } = readers.signIn(f.actors.staff);
      const queue: StaffQueueOptions = { session, page: 1, view: 'all', taskLabels: {} };
      const filters = { authority, assignment: 'mine', limit: 1 } as const;

      const shared = await getStaffClaimsList({ ...filters, queue, search: CASE_MARKER });
      expect(shared?.claims.map(({ id }) => id)).toEqual([submittedId]);
      expect(shared?.counts.all).toBe(1);

      const draftOnly = await getStaffClaimsList({ ...filters, queue, search: draftTitle });
      expect(draftOnly?.claims).toEqual([]);
      expect(draftOnly?.counts).toEqual({ all: 0, office: 0, member: 0, late: 0 });
    });
  });
}
