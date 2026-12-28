import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { ComponentProps } from 'react';
import { vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  headersMock: vi.fn(() => Promise.resolve(new Headers())),
  redirectMock: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  notFoundMock: vi.fn(() => {
    throw new Error('notFound');
  }),
  getSessionMock: vi.fn<() => Promise<unknown>>().mockResolvedValue(null),
  authorizeSessionTenantMock: vi.fn(),
  getAgentLeadsCoreMock: vi.fn(),
  getAgentPendingLeads: vi.fn(),
  withTenantContextMock: vi.fn(),
}));

vi.mock('next/headers', () => ({
  headers: hoisted.headersMock,
}));

vi.mock('next/navigation', () => ({
  notFound: hoisted.notFoundMock,
  redirect: hoisted.redirectMock,
}));

vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@/i18n/routing', () => ({ Link: (props: ComponentProps<'a'>) => <a {...props} /> }));

vi.mock('@/lib/auth', () => ({
  auth: {
    api: {
      getSession: hoisted.getSessionMock,
    },
  },
}));

vi.mock('@/lib/tenant-authority.server', () => ({
  authorizeSessionTenant: hoisted.authorizeSessionTenantMock,
}));

vi.mock('@interdomestik/database', () => ({
  withTenantContext: hoisted.withTenantContextMock,
}));

vi.mock('@/features/agent/leads/components/AgentLeadsProPage', () => ({
  AgentLeadsProPage: () => null,
}));

vi.mock('./_core', async importOriginal => ({
  ...(await importOriginal<typeof import('./_core')>()),
  getAgentLeadsCore: hoisted.getAgentLeadsCoreMock,
  getAgentPendingLeads: hoisted.getAgentPendingLeads,
}));

import AgentLeadsEntry from './_core.entry';
import AgentLeadsPage from './page';
import AgentWorkspaceLeadsPage from '../workspace/leads/page';

export const agentUser = {
  id: 'agent-1',
  role: 'agent',
  tenantId: 'tenant-1',
  branchId: 'branch-1',
};

type Page = typeof AgentLeadsEntry;

export function authorizeAs(user: Record<string, string | null | undefined> | null) {
  const authority = mintTestTenantAuthority(agentUser.tenantId, {
    userId: agentUser.id,
    role: agentUser.role,
    branchId: agentUser.branchId,
  });
  hoisted.authorizeSessionTenantMock.mockResolvedValue(
    user ? { session: { user }, authority } : null
  );
  return authority;
}

// Identity the request might carry; the page must never read it.
const injected = {
  locale: 'en',
  agentId: 'agent-2',
  branchId: 'branch-2',
  tenantId: 'tenant-2',
};

export function render(page: Page, status?: string, cohort?: string) {
  const props = {
    params: Promise.resolve(injected),
    searchParams: Promise.resolve({ ...injected, status, cohort }),
  };
  return page(props as never);
}

export const routes = [
  ['/agent/leads', AgentLeadsPage as Page],
  ['/agent/workspace/leads', AgentWorkspaceLeadsPage as Page],
] as const;

export function resetLeadMocks() {
  vi.clearAllMocks();
  hoisted.withTenantContextMock.mockImplementation(
    (_context: unknown, callback: (tx: unknown) => unknown) =>
      Promise.resolve(callback({ tx: true }))
  );
  hoisted.getAgentLeadsCoreMock.mockResolvedValue([]);
}

export { hoisted };
