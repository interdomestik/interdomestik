import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { ComponentProps } from 'react';
import { beforeEach, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  membersMock: vi.fn(),
  branchFindFirstMock: vi.fn(),
  ensureTenantIdMock: vi.fn(() => 'tenant-1'),
  getAgentLeaderboardCoreMock: vi.fn(),
  getAgentUsersCore: vi.fn(),
  getAgentRenewals: vi.fn(),
  readAgentHomeCrmContact: vi.fn(),
  getAgentLeadsCore: vi.fn(),
  getAgentPendingLeadCount: vi.fn(),
  getSessionMock: vi.fn(),
  getTranslationsMock: vi.fn(() => Promise.resolve((key: string) => key)),
  headersMock: vi.fn(() => Promise.resolve(new Headers())),
  redirectMock: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  setRequestLocaleMock: vi.fn(),
  statsCoreMock: vi.fn(),
  withTenantContextMock: vi.fn(),
}));

vi.mock('@interdomestik/domain-agent', () => ({
  getAgentMemberCount: hoisted.membersMock,
}));

vi.mock('next/headers', () => ({
  headers: hoisted.headersMock,
}));

vi.mock('next/navigation', () => ({
  redirect: hoisted.redirectMock,
}));

vi.mock('next-intl/server', () => ({
  getTranslations: hoisted.getTranslationsMock,
  setRequestLocale: hoisted.setRequestLocaleMock,
}));

vi.mock('@/lib/auth', () => ({
  auth: {
    api: {
      getSession: hoisted.getSessionMock,
    },
  },
}));

export const sessionAuthority = mintTestTenantAuthority('tenant-1', {
  userId: 'agent-1',
  role: 'agent',
  branchId: 'branch-1',
});

vi.mock('@/actions/commissions/context', () => ({
  getActionContext: async () => ({
    session: await hoisted.getSessionMock(),
    authority: sessionAuthority,
  }),
}));

vi.mock('@interdomestik/shared-auth', () => ({
  ensureTenantId: hoisted.ensureTenantIdMock,
}));

vi.mock('@interdomestik/database', () => ({
  withTenantContext: hoisted.withTenantContextMock,
}));

vi.mock('@/app/[locale]/(agent)/agent/_core', () => ({
  getAgentDashboardV2StatsCore: hoisted.statsCoreMock,
}));

vi.mock('@/actions/leaderboard/get', () => ({
  getAgentLeaderboardCore: hoisted.getAgentLeaderboardCoreMock,
}));

vi.mock('@/actions/agent-users/get', () => ({
  getAgentUsersCore: hoisted.getAgentUsersCore,
  getAgentRenewals: hoisted.getAgentRenewals,
}));
vi.mock('@/adapters/crm/agent-home-contact-repository', () => ({
  readAgentHomeCrmContact: hoisted.readAgentHomeCrmContact,
}));
vi.mock('@/app/[locale]/(agent)/agent/leads/_core', () => ({
  getAgentLeadsCore: hoisted.getAgentLeadsCore,
  getAgentPendingLeadCount: hoisted.getAgentPendingLeadCount,
}));
vi.mock('@/components/crm/log-activity-dialog', () => ({
  LogActivityDialog: ({
    entityId,
    entityName,
    homeTriggerLabel,
  }: {
    entityId: string;
    entityName?: string;
    homeTriggerLabel: string;
  }) => (
    <button type="button" data-lead={entityId} data-contact-name={entityName}>
      {homeTriggerLabel}
    </button>
  ),
}));
vi.mock('@/features/agent/leads/components/CreateLeadDialog', () => ({
  CreateLeadDialog: ({ registration }: { registration: boolean }) => (
    <button type="button">{registration ? 'Register member' : 'Add contact'}</button>
  ),
}));

vi.mock('@/components/agent/agent-verified-id', () => ({
  AgentVerifiedID: () => null,
}));

vi.mock('@/components/agent/leaderboard-card', () => ({
  LeaderboardCard: () => null,
}));

vi.mock('@/components/agent/pipeline-chart', () => ({
  PipelineChart: () => null,
}));

vi.mock('@/components/dashboard/matte-anchor-card', () => ({
  MatteAnchorCard: ({ href }: { href: string }) => <a href={href}>{href}</a>,
}));

vi.mock('@/i18n/routing', () => ({
  Link: ({
    children,
    href,
    prefetch: _prefetch,
    ...props
  }: Omit<ComponentProps<'a'>, 'href'> & {
    href: string | { pathname: string; query: Record<string, string> };
    prefetch?: boolean;
  }) => (
    <a
      {...props}
      href={typeof href === 'string' ? href : `${href.pathname}?${new URLSearchParams(href.query)}`}
    >
      {children}
    </a>
  ),
}));

vi.mock('@/lib/localize-seeded-branch-name', () => ({
  localizeSeededBranchName: (name: string) => name,
}));

beforeEach(() => {
  vi.clearAllMocks();
  hoisted.withTenantContextMock.mockImplementation(
    (_context: unknown, callback: (tx: unknown) => unknown) =>
      Promise.resolve(
        callback({
          query: { branches: { findFirst: hoisted.branchFindFirstMock } },
        })
      )
  );
  hoisted.ensureTenantIdMock.mockReturnValue('tenant-1');
  hoisted.getSessionMock.mockResolvedValue({
    user: {
      id: 'agent-1',
      role: 'agent',
      tenantId: 'tenant-1',
      branchId: 'branch-1',
      name: 'Agent One',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  });
  hoisted.membersMock.mockResolvedValue(3);
  hoisted.statsCoreMock.mockResolvedValue({
    newLeads: 1,
    contactedLeads: 2,
    wonDeals: 3,
    totalPaidCommission: 4,
    clientCount: 5,
  });
  hoisted.branchFindFirstMock.mockResolvedValue({ name: 'Prishtina' });
  hoisted.getAgentUsersCore.mockResolvedValue([]);
  hoisted.getAgentRenewals.mockResolvedValue([]);
  hoisted.getAgentLeadsCore.mockResolvedValue([]);
  hoisted.getAgentPendingLeadCount.mockResolvedValue(0);
  hoisted.readAgentHomeCrmContact.mockResolvedValue(null);
  hoisted.getAgentLeaderboardCoreMock.mockResolvedValue({
    success: true,
    data: {
      topAgents: [],
      currentUserRank: null,
      period: 'month',
    },
  });
});

export { hoisted };
