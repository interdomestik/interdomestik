import { agentClients, and, eq } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';

export type AgentMemberDetail = {
  member: {
    id: string;
    fullName: string;
    membershipNumber: string;
  };
};

/**
 * Assignment-scoped member identity for the agent portal. Attribution never grants claim access
 * (ACT-04 deny-by-default, IDA-CRM-007), so the detail carries no claim data.
 */
export async function getAgentMemberDetail(params: {
  agentId: string;
  authority: TenantAuthority;
  memberId: string;
}): Promise<AgentMemberDetail | null> {
  const { agentId, authority, memberId } = params;
  const { tenantId } = readTenantAuthority(authority);

  const assignment = await withTenantAuthority(authority, tx =>
    tx.query.agentClients.findFirst({
      where: and(
        eq(agentClients.tenantId, tenantId),
        eq(agentClients.agentId, agentId),
        eq(agentClients.memberId, memberId),
        eq(agentClients.status, 'active')
      ),
      columns: { id: true },
      with: {
        member: {
          columns: { id: true, name: true, memberNumber: true },
        },
      },
    })
  );

  if (!assignment?.member) {
    return null;
  }

  return {
    member: {
      id: assignment.member.id,
      fullName: assignment.member.name,
      membershipNumber: assignment.member.memberNumber ?? '—',
    },
  };
}
