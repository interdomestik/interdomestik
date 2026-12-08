import type { TenantTransaction } from '@interdomestik/database';
import {
  agentClients,
  officeAgentContactRequests as requests,
  user,
} from '@interdomestik/database/schema';
import { and, eq, exists, ne, notExists } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

export function officeContactAttribution(tx: TenantTransaction) {
  const member = alias(user, 'member');
  const agent = alias(user, 'agent');
  const other = alias(agentClients, 'other');
  // db-access-guard: tenant-scoped -- reason: every attribution and profile join follows the parent request tenant.
  return exists(
    tx
      .select({ id: agentClients.id })
      .from(agentClients)
      .innerJoin(
        member,
        and(eq(member.tenantId, agentClients.tenantId), eq(member.id, agentClients.memberId))
      )
      .innerJoin(
        agent,
        and(eq(agent.tenantId, agentClients.tenantId), eq(agent.id, agentClients.agentId))
      )
      .where(
        and(
          eq(agentClients.tenantId, requests.tenantId),
          eq(agentClients.id, requests.attributionId),
          eq(agentClients.memberId, requests.memberId),
          eq(agentClients.agentId, requests.agentId),
          eq(agentClients.status, 'active'),
          eq(member.role, 'member'),
          eq(agent.role, 'agent'),
          notExists(
            tx
              .select({ id: other.id })
              .from(other)
              .where(
                and(
                  eq(other.tenantId, agentClients.tenantId),
                  eq(other.memberId, agentClients.memberId),
                  ne(other.id, agentClients.id),
                  eq(other.status, 'active')
                )
              )
          )
        )
      )
  );
}
