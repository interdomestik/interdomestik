// Shared harness for the information request command suites: module mocks, canonical input and
// a mocked tenant transaction whose reads return `h.rows` in order.
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { beforeEach, vi, type Mock } from 'vitest';
import { mockInformationRequestQuery } from './information-request.test-support';

const hMocks = vi.hoisted(() => ({
  rows: [] as unknown[][],
  insert: vi.fn(),
  notify: vi.fn(),
  lockRecipient: vi.fn(),
  transaction: vi.fn(),
  where: vi.fn(),
}));
vi.mock('@interdomestik/domain-communications/notification-deliveries', () => ({
  enqueueInformationRequestCreatedNotification: hMocks.notify,
  lockClaimNotificationRecipient: hMocks.lockRecipient,
}));
vi.mock('@interdomestik/database', async importOriginal => {
  const actual = await importOriginal<typeof import('@interdomestik/database')>();
  return { ...actual, withTenantContext: hMocks.transaction };
});
import { CLAIM_STATUS_LIFECYCLE_STATE_MAP } from './lifecycle-state';

export const session = { user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' } };
export const authority: TenantAuthority = mintTestTenantAuthority('tenant-1');
export const input = {
  claimId: 'claim-1',
  correlationId: '12345678-1234-4234-8234-123456789012',
  requestedInformation: 'Repair estimate',
  explanationForMember: 'Needed to assess the damage.',
  dueAt: '2026-01-01T10:00:00.000Z',
};
export const owned = {
  staffId: 'staff-1',
  userId: 'member-1',
  title: 'Car damage',
  caseState: 'verification',
  recoveryState: 'not_started',
};
export const statesOf = (status: keyof typeof CLAIM_STATUS_LIFECYCLE_STATE_MAP) => ({
  caseState: CLAIM_STATUS_LIFECYCLE_STATE_MAP[status].caseLifecycleState,
  recoveryState: CLAIM_STATUS_LIFECYCLE_STATE_MAP[status].recoveryLifecycleState,
});
export const existing = {
  ...input,
  id: 'request-1',
  createdByStaffId: 'staff-1',
  dueAt: new Date(input.dueAt),
};

/** Registers the per-test reset of the mocked tenant transaction and recipient lock. */
export function useInformationRequestHarness() {
  beforeEach(() => {
    vi.clearAllMocks();
    hMocks.lockRecipient.mockResolvedValue({ id: 'member-1', role: 'member', emailVerified: true });
    hMocks.rows = [[owned], [], [{ id: 'request-1' }]];
    const chain = () =>
      mockInformationRequestQuery(
        hMocks.rows.shift() ?? [],
        ['from', 'for', 'innerJoin', 'leftJoin', 'orderBy', 'onConflictDoNothing', 'returning'],
        hMocks.where
      );
    hMocks.insert.mockImplementation(() => ({ values: vi.fn(() => chain()) }));
    hMocks.transaction.mockImplementation((_context, run) =>
      run({ select: chain, insert: hMocks.insert })
    );
  });
}

// vi.hoisted bindings cannot be exported directly; these aliases are the shared handles.
type HarnessMocks = {
  rows: unknown[][];
  insert: Mock;
  notify: Mock;
  lockRecipient: Mock;
  transaction: Mock;
  where: Mock;
};
export const h: HarnessMocks = hMocks;
