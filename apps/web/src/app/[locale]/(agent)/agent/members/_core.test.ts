import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  getAgentMembersListReadModelMock: vi.fn(),
}));

vi.mock('@/features/agent/members/server/get-agent-members-read-model', () => ({
  getAgentMembersListReadModel: hoisted.getAgentMembersListReadModelMock,
}));

import { getAgentMembersPageData } from './_core';

describe('getAgentMembersPageData', () => {
  const authority = mintTestTenantAuthority('tenant-1', { userId: 'agent-1', role: 'agent' });

  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.getAgentMembersListReadModelMock.mockResolvedValue({
      members: [
        { memberId: 'member-1', name: 'Arta', memberNumber: 'MEM-1' },
        { memberId: 'member-2', name: 'Besa', memberNumber: null },
      ],
    });
  });

  it('loads members with trimmed search and no claim summary', async () => {
    const data = await getAgentMembersPageData({ searchParams: { q: '  arta  ' }, authority });

    expect(hoisted.getAgentMembersListReadModelMock).toHaveBeenCalledWith({
      agentId: 'agent-1',
      tenantId: 'tenant-1',
      role: 'agent',
      query: 'arta',
    });
    expect(data).toEqual({
      members: [
        { memberId: 'member-1', name: 'Arta', memberNumber: 'MEM-1' },
        { memberId: 'member-2', name: 'Besa', memberNumber: null },
      ],
      search: 'arta',
    });
  });

  it('forwards the effective access tenant read from the session capability', async () => {
    const effectiveAuthority = mintTestTenantAuthority('tenant_mk', {
      accessTenantId: 'tenant_mk',
      userId: 'agent-1',
      role: 'agent',
    });
    await getAgentMembersPageData({ authority: effectiveAuthority });

    expect(hoisted.getAgentMembersListReadModelMock).toHaveBeenCalledWith({
      agentId: 'agent-1',
      tenantId: 'tenant_mk',
      role: 'agent',
      query: undefined,
    });
  });

  it('forwards the actual session principal instead of assuming an agent role', async () => {
    const memberAuthority = mintTestTenantAuthority('tenant-1', {
      userId: 'user-9',
      role: 'member',
    });
    await getAgentMembersPageData({ authority: memberAuthority });

    expect(hoisted.getAgentMembersListReadModelMock).toHaveBeenCalledWith({
      agentId: 'user-9',
      tenantId: 'tenant-1',
      role: 'member',
      query: undefined,
    });
  });

  it.each([{} as TenantAuthority, mintTestTenantAuthority('tenant-1')])(
    'fails before reading without a registered session principal',
    async invalidAuthority => {
      await expect(getAgentMembersPageData({ authority: invalidAuthority })).rejects.toThrow();
      expect(hoisted.getAgentMembersListReadModelMock).not.toHaveBeenCalled();
    }
  );
});
