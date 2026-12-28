import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  agentUser,
  authorizeWith,
  hoisted,
  render,
  resetLeadMocks,
  routes,
} from './_core.entry.test-support';

import AgentLeadsEntry from './_core.entry';
import AgentLeadsPage from './page';
import AgentWorkspaceLeadsPage from '../workspace/leads/page';

const authorizeAs = (user: Parameters<typeof authorizeWith>[0]) =>
  authorizeWith(
    user,
    mintTestTenantAuthority(agentUser.tenantId, {
      userId: agentUser.id,
      role: agentUser.role,
      branchId: agentUser.branchId,
    })
  );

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

describe.each(routes)('%s', (_route, page) => {
  beforeEach(resetLeadMocks);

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
});
