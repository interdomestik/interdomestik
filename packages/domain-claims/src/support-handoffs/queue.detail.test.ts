import { mocks } from './queue.test-support';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getStaffSupportHandoffDetail } from './queue';

function mockSelectRows(rows: unknown[]) {
  const query = {
    from: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue(rows),
    where: vi.fn().mockReturnThis(),
  };
  mocks.db.select.mockReturnValue(query);
  return query;
}

const authority = mintTestTenantAuthority('tenant-1');

describe('getStaffSupportHandoffDetail', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns scoped detail fields with normalized lifecycle timestamps and actor names', async () => {
    const query = mockSelectRows([
      {
        acceptedAt: new Date('2026-05-04T08:30:00.000Z'),
        acceptedByName: 'Staff One',
        closedAt: null,
        closedByName: null,
        closeReason: null,
        contactPreference: 'phone',
        memberId: 'member-1',
        memberReply: 'This resolves my request.',
        memberReplyAt: new Date('2026-05-04T11:10:00.000Z'),
        memberReplyResponseVersion: 2,
        publicResponse: 'We are checking this.',
        publicResponseAt: new Date('2026-05-04T11:00:00.000Z'),
        publicResponseAcknowledgedAt: new Date('2026-05-04T11:05:00.000Z'),
        publicResponseAcknowledgedById: 'member-1',
        publicResponseAcknowledgedVersion: 2,
        publicResponseVersion: 2,
        reassignedAt: '2026-05-04T10:00:00.000Z',
        reassignedByName: 'Staff Two',
        reassignReason: 'Specialist needed',
        source: 'member_help',
      },
    ]);

    const detail = await getStaffSupportHandoffDetail({
      branchId: 'branch-1',
      handoffId: 'handoff-1',
      staffId: 'staff-1',
      authority,
      viewerRole: 'staff',
    });

    expect(mocks.db.select).toHaveBeenCalledWith(
      expect.objectContaining({
        acceptedAt: 'support_handoffs.accepted_at',
        acceptedByName: expect.any(String),
        closedAt: 'support_handoffs.closed_at',
        closedByName: expect.any(String),
        contactPreference: 'support_handoffs.contact_preference',
        publicResponse: 'support_handoffs.public_response',
        publicResponseAt: 'support_handoffs.public_response_at',
        publicResponseAcknowledgedAt: 'support_handoffs.public_response_acknowledged_at',
        publicResponseAcknowledgedById: 'support_handoffs.public_response_acknowledged_by_id',
        publicResponseAcknowledgedVersion: 'support_handoffs.public_response_acknowledged_version',
        publicResponseVersion: 'support_handoffs.public_response_version',
        memberReply: 'support_handoffs.member_reply',
        memberReplyAt: 'support_handoffs.member_reply_at',
        memberReplyResponseVersion: 'support_handoffs.member_reply_response_version',
        source: 'support_handoffs.source',
      })
    );
    expect(mocks.eq).toHaveBeenCalledWith('support_handoffs.id', 'handoff-1');
    expect(mocks.eq).toHaveBeenCalledWith('support_handoffs.branch_id', 'branch-1');
    expect(mocks.eq).toHaveBeenCalledWith('support_handoffs.staff_id', 'staff-1');
    expect(query.limit).toHaveBeenCalledWith(1);
    expect(detail).toEqual({
      acceptedAt: '2026-05-04T08:30:00.000Z',
      acceptedByName: 'Staff One',
      closedAt: null,
      closedByName: null,
      closeReason: null,
      contactPreference: 'phone',
      memberReply: {
        memberReply: 'This resolves my request.',
        memberReplyAt: '2026-05-04T11:10:00.000Z',
        memberReplyResponseVersion: 2,
      },
      publicResponse: {
        publicResponse: 'We are checking this.',
        publicResponseAt: '2026-05-04T11:00:00.000Z',
        publicResponseAcknowledged: true,
        publicResponseAcknowledgedAt: '2026-05-04T11:05:00.000Z',
        publicResponseAcknowledgedVersion: 2,
        publicResponseVersion: 2,
      },
      reassignedAt: '2026-05-04T10:00:00.000Z',
      reassignedByName: 'Staff Two',
      reassignReason: 'Specialist needed',
      source: 'member_help',
    });
  });

  it('lets branch managers fetch branch-scoped detail without staff fallback filtering', async () => {
    mockSelectRows([]);

    await getStaffSupportHandoffDetail({
      branchId: 'branch-1',
      handoffId: 'handoff-1',
      staffId: 'manager-1',
      authority,
      viewerRole: 'branch_manager',
    });

    expect(mocks.eq).toHaveBeenCalledWith('support_handoffs.branch_id', 'branch-1');
    expect(mocks.eq).not.toHaveBeenCalledWith('support_handoffs.staff_id', 'manager-1');
  });

  // Deferred to the post-pilot Branches feature: queue.ts is baseline-listed and stays unchanged here.
  // Its only production caller (apps/web/src/actions/support-handoffs/detail.ts) rejects branchless
  // managers before calling it, and the pilot launch check rejects any branch-manager account.
  it.todo('denies branchless managers in the detail reader before any query');

  it('retains own-or-unassigned filtering for branchless ordinary staff', async () => {
    mockSelectRows([]);
    await getStaffSupportHandoffDetail({
      authority,
      branchId: null,
      handoffId: 'handoff-1',
      staffId: 'staff-1',
      viewerRole: 'staff',
    });
    expect(mocks.eq).toHaveBeenCalledWith('support_handoffs.staff_id', 'staff-1');
    expect(mocks.isNull).toHaveBeenCalledWith('support_handoffs.staff_id');
  });

  it('returns null when the handoff is not visible in scope', async () => {
    const query = mockSelectRows([]);

    await expect(
      getStaffSupportHandoffDetail({
        branchId: 'branch-1',
        handoffId: 'missing',
        staffId: 'staff-1',
        authority,
        viewerRole: 'staff',
      })
    ).resolves.toBeNull();

    expect(mocks.withTenant).toHaveBeenCalledExactlyOnceWith(
      'tenant-1',
      'support_handoffs.tenant_id',
      {
        conditions: [
          { left: 'support_handoffs.id', op: 'eq', right: 'missing' },
          { left: 'support_handoffs.branch_id', op: 'eq', right: 'branch-1' },
          {
            conditions: [
              { left: 'support_handoffs.staff_id', op: 'eq', right: 'staff-1' },
              { column: 'support_handoffs.staff_id', op: 'isNull' },
            ],
            op: 'or',
          },
        ],
        op: 'and',
      }
    );
    expect(query.where).toHaveBeenCalledExactlyOnceWith(mocks.withTenant.mock.results[0]?.value);
    expect(query.limit).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('keeps each lifecycle actor lookup inside the detail tenant', async () => {
    const tenantId = 'tenant-2';
    const readerId = 'manager-2';
    const readerAuthority = mintTestTenantAuthority(tenantId, {
      userId: readerId,
      role: 'branch_manager',
    });
    const query = mockSelectRows([]);

    await expect(
      getStaffSupportHandoffDetail({
        authority: readerAuthority,
        branchId: 'branch-2',
        handoffId: 'handoff-1',
        staffId: readerId,
        viewerRole: 'branch_manager',
      })
    ).resolves.toBeNull();

    const actorJoins = [
      ['support_handoff_accepted_by', 'support_handoffs.accepted_by_id'],
      ['support_handoff_reassigned_by', 'support_handoffs.reassigned_by_id'],
      ['support_handoff_closed_by', 'support_handoffs.closed_by_id'],
    ];
    expect(query.leftJoin.mock.calls).toEqual(
      actorJoins.map(([alias, actorColumn]) => [
        expect.objectContaining({ alias }),
        {
          conditions: [
            { left: actorColumn, op: 'eq', right: `${alias}.id` },
            { left: `${alias}.tenant_id`, op: 'eq', right: tenantId },
          ],
          op: 'and',
        },
      ])
    );
    expect(mocks.withTenant).toHaveBeenCalledExactlyOnceWith(
      tenantId,
      'support_handoffs.tenant_id',
      {
        conditions: [
          { left: 'support_handoffs.id', op: 'eq', right: 'handoff-1' },
          { left: 'support_handoffs.branch_id', op: 'eq', right: 'branch-2' },
        ],
        op: 'and',
      }
    );
    expect(query.where).toHaveBeenCalledExactlyOnceWith(mocks.withTenant.mock.results[0]?.value);
  });
});
