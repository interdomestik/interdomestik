import { vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  contextState: { active: false },
  findClaimFirst: vi.fn(),
  globalFindClaimFirst: vi.fn(),
  requestLimit: vi.fn(),
  requestWhere: vi.fn(),
  requestInnerJoin: vi.fn(),
  requestFrom: vi.fn(),
  requestSelect: vi.fn(),
  withTenantContext: vi.fn(),
  and: vi.fn((...args: unknown[]) => ({ op: 'and', args })),
  eq: vi.fn((left: unknown, right: unknown) => ({ op: 'eq', left, right })),
}));

vi.mock('@interdomestik/database', () => ({
  db: {
    query: {
      claims: {
        findFirst: hoisted.globalFindClaimFirst,
      },
    },
  },
  claims: {
    id: 'claims.id',
    tenantId: 'claims.tenant_id',
    userId: 'claims.user_id',
  },
  claimInformationRequests: {
    id: 'claim_information_requests.id',
    claimId: 'claim_information_requests.claim_id',
    tenantId: 'claim_information_requests.tenant_id',
    status: 'claim_information_requests.status',
  },
  withTenantContext: hoisted.withTenantContext,
}));

vi.mock('drizzle-orm', () => ({
  and: hoisted.and,
  eq: hoisted.eq,
}));

export { hoisted as uploadAccessMocks };

// access.ts reaches evidence-confirmation, whose notice writer loads the full schema; the
// drizzle-orm stub above cannot build it, and no access path sends a notice.
vi.mock('@interdomestik/domain-communications/notification-deliveries', () => ({
  enqueueInformationRequestAnsweredNotification: vi.fn(),
}));
