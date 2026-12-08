import { officeAgentContactRequests as requests } from '@interdomestik/database/schema';
import { sql } from 'drizzle-orm';

export function officeContactAttribution() {
  return sql`exists (
    select 1
    from public.agent_clients link
    join public."user" member on member.tenant_id = link.tenant_id and member.id = link.member_id
    join public."user" agent on agent.tenant_id = link.tenant_id and agent.id = link.agent_id
    where link.tenant_id = ${requests.tenantId} and link.id = ${requests.attributionId}
      and link.member_id = ${requests.memberId} and link.agent_id = ${requests.agentId}
      and link.status = 'active' and member.role = 'member' and agent.role = 'agent'
      and not exists (
        select 1 from public.agent_clients other
        where other.tenant_id = link.tenant_id and other.member_id = link.member_id
          and other.id <> link.id and other.status = 'active'
      )
  )`;
}
