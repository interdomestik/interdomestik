import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { render as renderView, screen, within } from '@testing-library/react';
import { isValidElement, type ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ContactProgress } from '@/features/agent/leads/components/contact-progress';

const hoisted = vi.hoisted(() => ({
  headersMock: vi.fn(async () => new Headers()),
  redirectMock: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  notFoundMock: vi.fn(() => {
    throw new Error('notFound');
  }),
  getSessionMock: vi.fn<() => Promise<unknown>>(async () => null),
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
  getTranslations: async () => (key: string) => key,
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

const agentUser = { id: 'agent-1', role: 'agent', tenantId: 'tenant-1', branchId: 'branch-1' };

type Page = typeof AgentLeadsEntry;

function authorizeAs(user: Record<string, string | null | undefined> | null) {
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

function render(page: Page, status?: string, cohort?: string) {
  const props = {
    params: Promise.resolve(injected),
    searchParams: Promise.resolve({ ...injected, status, cohort }),
  };
  return page(props as never);
}

function expectNoLeadRead() {
  expect(hoisted.getAgentLeadsCoreMock).not.toHaveBeenCalled();
  expect(hoisted.getAgentPendingLeads).not.toHaveBeenCalled();
  expect(hoisted.withTenantContextMock).not.toHaveBeenCalled();
}

describe('both leads pages are the agent leads entry', () => {
  it('renders the same function, so both URLs share one visibility rule', () => {
    expect(AgentLeadsPage).toBe(AgentLeadsEntry);
    expect(AgentWorkspaceLeadsPage).toBe(AgentLeadsEntry);
  });
});

describe.each([
  ['/agent/leads', AgentLeadsPage as Page],
  ['/agent/workspace/leads', AgentWorkspaceLeadsPage as Page],
])('%s', (_route, page) => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.withTenantContextMock.mockImplementation(
      (_context: unknown, callback: (tx: unknown) => unknown) =>
        Promise.resolve(callback({ tx: true }))
    );
    hoisted.getAgentLeadsCoreMock.mockResolvedValue([]);
  });

  it('redirects an unauthenticated request to the locale login path without a read', async () => {
    authorizeAs(null);

    await expect(render(page)).rejects.toThrow('redirect:/en/login');
    expectNoLeadRead();
  });

  it('authorizes once and never reads the session a second time', async () => {
    authorizeAs(agentUser);

    await render(page);

    expect(hoisted.authorizeSessionTenantMock).toHaveBeenCalledTimes(1);
    expect(hoisted.getSessionMock).not.toHaveBeenCalled();
  });

  it.each([
    'member',
    'staff',
    'branch_manager',
    'admin',
    'tenant_admin',
    'super_admin',
    'promoter',
  ])('refuses a %s session without a read', async role => {
    authorizeAs({ ...agentUser, role });

    await expect(render(page)).rejects.toThrow('notFound');
    expectNoLeadRead();
  });

  it('refuses a session without a role without a read', async () => {
    authorizeAs({ ...agentUser, role: undefined });

    await expect(render(page)).rejects.toThrow('notFound');
    expectNoLeadRead();
  });

  it('refuses a staff session that the layout admitted by an explicit agent-portal grant', async () => {
    // The layout admits explicit tenant grants (effective-portal-access); the session role decides.
    authorizeAs({ id: 'staff-1', role: 'staff', tenantId: 'tenant-1', branchId: 'branch-1' });

    await expect(render(page)).rejects.toThrow('notFound');
    expectNoLeadRead();
  });

  it.each([
    ['no branch', undefined],
    ['a null branch', null],
    ['a blank branch', '  '],
  ])('refuses an agent with %s without a read', async (_label, branchId) => {
    authorizeAs({ ...agentUser, branchId });

    await expect(render(page)).rejects.toThrow('notFound');
    expectNoLeadRead();
  });

  it('propagates a missing tenant without a read', async () => {
    const missing = Object.assign(new Error('Missing tenant'), { name: 'MissingTenantError' });
    hoisted.authorizeSessionTenantMock.mockRejectedValue(missing);

    await expect(render(page)).rejects.toBe(missing);
    expectNoLeadRead();
  });

  it('propagates a failed lead read', async () => {
    authorizeAs(agentUser);
    const failure = new Error('read failed');
    hoisted.getAgentLeadsCoreMock.mockRejectedValue(failure);

    await expect(render(page)).rejects.toBe(failure);
  });

  it("reads the agent's own leads with identity only from the authorization result", async () => {
    const authority = authorizeAs(agentUser);
    hoisted.getAgentLeadsCoreMock.mockResolvedValue([{ id: 'lead-1' }]);

    await expect(render(page)).resolves.toBeDefined();

    expect(hoisted.withTenantContextMock).toHaveBeenCalledWith(authority, expect.any(Function));
    // The params and search params name agent-2, branch-2 and tenant-2; none of them is used.
    expect(hoisted.getAgentLeadsCoreMock).toHaveBeenCalledTimes(1);
    expect(hoisted.getAgentLeadsCoreMock).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', agentId: 'agent-1', branchId: 'branch-1' },
      { db: { tx: true } }
    );
  });

  it('uses only the authorized session and authority for the payment filter', async () => {
    const authority = authorizeAs(agentUser);
    const leads = [{ id: 'pending-lead' }];
    hoisted.getAgentPendingLeads.mockResolvedValueOnce(leads);
    const result = await render(page, 'payment_pending');

    expect(hoisted.getAgentLeadsCoreMock).not.toHaveBeenCalled();
    expect(hoisted.getAgentPendingLeads).toHaveBeenCalledExactlyOnceWith({
      session: { user: agentUser },
      authority,
    });
    expect(result.props).toMatchObject({ leads, paymentPending: true });
  });

  it('marks a filtered read failure separately from an empty queue', async () => {
    authorizeAs(agentUser);
    hoisted.getAgentPendingLeads.mockRejectedValueOnce(new Error('read failed'));
    const result = await render(page, 'payment_pending');

    expect(result.props).toMatchObject({ leads: [], paymentPending: true, readFailed: true });
  });

  it('opens the cohort member list and omits a status-only conversion', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2027-05-14T10:00:00Z'));
      authorizeAs(agentUser);
      const createdAt = new Date('2027-05-13T10:00:00Z');
      const converted = {
        id: 'converted',
        createdAt,
        status: 'converted',
        convertedUserId: 'member-1',
      };
      hoisted.getAgentLeadsCoreMock.mockResolvedValueOnce([
        converted,
        { ...converted, id: 'status-only', convertedUserId: null },
      ]);
      const result = await render(page, undefined, 'currentMembers');
      expect(result.props).toMatchObject({
        leads: [converted],
        cohort: { title: 'becameMembers' },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('matches each contact progress count to the rows on its linked leads page', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2027-05-14T10:00:00Z'));
      authorizeAs(agentUser);
      const makeLead = (
        id: string,
        date: string,
        status: string,
        convertedUserId: string | null
      ) => ({
        id,
        createdAt: new Date(date),
        status,
        convertedUserId,
      });
      hoisted.getAgentLeadsCoreMock.mockResolvedValue([
        makeLead('waiting', '2027-05-05', 'payment_pending', null),
        makeLead('member', '2027-05-06', 'converted', 'member-1'),
        makeLead('status-only', '2027-05-06', 'converted', null),
        makeLead('closed', '2027-05-07', 'lost', null),
        makeLead('prior-member', '2027-04-08', 'converted', 'member-2'),
        makeLead('prior-contact', '2027-04-10', 'new', null),
        makeLead('outside', '2027-03-08', 'new', null),
      ]);

      const entry = await render(page);
      const progress = entry.props.children;
      if (!isValidElement<ComponentProps<typeof ContactProgress>>(progress)) {
        throw new Error('Expected contact progress on the leads page');
      }
      renderView(await ContactProgress(progress.props));
      const disclosure = screen.getByTestId('agent-contact-progress');
      disclosure.setAttribute('open', '');

      for (const [filter, expected] of Object.entries({
        current: ['waiting', 'member', 'status-only', 'closed'],
        currentMembers: ['member'],
        previous: ['prior-member', 'prior-contact'],
        previousMembers: ['prior-member'],
        waiting: ['waiting'],
        closed: ['closed'],
      })) {
        const count = within(disclosure).getByTestId(`contact-count-${filter}`);
        const href = count.closest('a')?.getAttribute('href');
        expect(href).toBe(`/agent/leads?cohort=${filter}`);
        const linked = await render(
          page,
          undefined,
          new URLSearchParams(href?.split('?')[1]).get('cohort') ?? undefined
        );
        const rows: { id: string }[] = linked.props.leads;
        expect(rows.map(row => row.id)).toEqual(expected);
        expect(count.textContent).toBe(String(rows.length));
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
