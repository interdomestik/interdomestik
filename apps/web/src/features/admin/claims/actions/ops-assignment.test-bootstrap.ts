import { vi } from 'vitest';

import { opsActionBoundaryMocks } from './ops-assignment.test-fixture';

// Shared module mocks for the assignOwner action suites. Actions load through explicit awaited
// imports below after mock registration. Suites import actions and assignment constants from
// here, so a static re-export cannot capture an uninitialized action binding.
const writeRefusal = vi.hoisted(() =>
  vi.fn<typeof import('@/lib/audit.core').writeAuditEvent>().mockResolvedValue({ ok: true })
);
const mocks = {
  ...opsActionBoundaryMocks,
  directDbAccess: [] as string[],
  notifyAssigned: vi.fn(),
  writeRefusal,
};
vi.mock('@/lib/audit.core', () => ({
  writeAuditEvent: writeRefusal,
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.withTenantContext,
}));
vi.mock('@interdomestik/domain-claims/claims/transition-guard', () => ({
  isClaimStatusTransitionInGraph: () => true,
}));
vi.mock('./ops-status-action', () => ({ updateStatusAction: vi.fn() }));
// The assignee's in-app notice is the domain command's own write (domain-claims assign.test.ts);
// here it is a recorded boundary.
vi.mock('@interdomestik/domain-communications/notification-deliveries', () => ({
  enqueueClaimAssignedNotification: mocks.notifyAssigned,
}));
vi.mock('@interdomestik/database', async () => {
  const fixture = await import('./ops-assignment.test-fixture');
  return fixture.createDatabaseModuleMock(mocks.withTenantContext, mocks.directDbAccess);
});

const { assignOwner, unassignOwner } = await import('./ops-actions');
const { ASSIGNMENT_CONFLICT_ERROR, ASSIGNMENT_DRAFT_ERROR, ASSIGNMENT_TARGET_DENIED_ERROR } =
  await import('./ops-assignment-errors');

export {
  ASSIGNMENT_CONFLICT_ERROR,
  ASSIGNMENT_DRAFT_ERROR,
  ASSIGNMENT_TARGET_DENIED_ERROR,
  assignOwner,
  mocks as assignmentActionMocks,
  unassignOwner,
};
