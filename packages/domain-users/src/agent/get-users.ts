import {
  agentClients,
  eq,
  ilike,
  inArray,
  or,
  user,
  type subscriptions,
} from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withTenant } from '@interdomestik/database/tenant-security';
import {
  skopjeDate,
  skopjeDayStart,
} from '@interdomestik/domain-membership-billing/membership-calendar';
import { resolveEffectiveMembership } from '@interdomestik/domain-membership-billing/sponsor-coverage';
import { and, type SQL } from 'drizzle-orm';

import { ensureTenantId } from '@interdomestik/shared-auth';
import type { UserSession } from '../types';
import { UnauthorizedError } from '@interdomestik/shared-auth/errors';

type Filters = {
  search?: string;
  limit?: number;
  offset?: number;
};

type Subscription = typeof subscriptions.$inferSelect;
export type AgentUser = typeof user.$inferSelect & {
  agent: typeof user.$inferSelect | null;
  subscriptions: Subscription[];
  subscription: Subscription | null;
  membershipSource: 'sponsor' | 'subscription' | 'period' | 'none';
  unreadCount: number;
  alertLink: null;
};

type AgentUsersRead = {
  authority: TenantAuthority;
  session: UserSession | null;
  filters?: Filters;
};

export function getAgentUsersCore(params: AgentUsersRead): Promise<AgentUser[]> {
  return readAgentUsers(params);
}

export async function getAgentRenewals({
  authority,
  session,
  search,
  now = new Date(),
}: Omit<AgentUsersRead, 'filters'> & { search?: string; now?: Date }) {
  const branchId = session?.user.branchId;
  const { principal } = readTenantAuthority(authority);
  if (session?.user.role !== 'agent' || !branchId?.trim() || principal?.branchId !== branchId) {
    throw new UnauthorizedError('Unauthorized');
  }

  const before = skopjeDayStart(skopjeDate(now), 14);
  const clients = await readAgentUsers(
    { session, authority, filters: { search } },
    { branchId, now }
  );
  return clients.flatMap(client => {
    const { subscription } = client;
    const end = subscription?.currentPeriodEnd;
    if (
      client.membershipSource !== 'subscription' ||
      subscription?.branchId !== branchId ||
      subscription.status !== 'active' ||
      !end ||
      !(now < end && end < before)
    )
      return [];
    return [
      {
        id: client.id,
        name: client.name,
        email: client.email,
        end,
        start: subscription.currentPeriodStart,
      },
    ];
  });
}

async function readAgentUsers(
  params: AgentUsersRead,
  renewal?: { branchId: string; now: Date }
): Promise<AgentUser[]> {
  const { authority, session, filters } = params;

  if (!session || (session.user.role !== 'agent' && session.user.role !== 'admin')) {
    throw new UnauthorizedError('Unauthorized');
  }

  const { tenantId, principal } = readTenantAuthority(authority);
  const role = session.user.role;
  if (
    tenantId !== ensureTenantId(session) ||
    principal?.userId !== session.user.id ||
    principal.role !== role
  ) {
    throw new UnauthorizedError('Unauthorized');
  }

  // Every read runs in one tenant transaction carrying the actual verified session role.
  return await withTenantAuthority(authority, async tx => {
    const conditions: SQL[] = [inArray(user.role, ['user', 'member'])];
    if (renewal) conditions.push(eq(user.branchId, renewal.branchId));

    if (role === 'agent') {
      const links = await tx
        .select({ memberId: agentClients.memberId })
        .from(agentClients)
        .where(
          withTenant(
            tenantId,
            agentClients.tenantId,
            and(eq(agentClients.agentId, session.user.id), eq(agentClients.status, 'active'))
          )
        );

      const memberIds = links.map(link => link.memberId);

      if (memberIds.length === 0) {
        return [];
      }

      conditions.push(inArray(user.id, memberIds));
    }

    if (filters?.search) {
      const term = `%${filters.search}%`;
      const search = or(ilike(user.name, term), ilike(user.email, term));
      if (search) conditions.push(search);
    }

    const userConditions = conditions.length ? and(...conditions) : undefined;
    const users = await tx.query.user.findMany({
      where: withTenant(tenantId, user.tenantId, userConditions),
      orderBy: (users, { desc }) => [desc(users.createdAt)],
      limit: filters?.limit,
      offset: filters?.offset,
      with: {
        agent: true,
        subscriptions: {
          where: (subs, { eq: eqFn }) => eqFn(subs.tenantId, tenantId),
          orderBy: (subs, { desc: descFn }) => [descFn(subs.createdAt)],
          limit: 1,
        },
      },
    });

    const memberships = await resolveEffectiveMembership(
      tx,
      tenantId,
      users.map(row => row.id),
      renewal?.now ?? new Date()
    );
    return users.map(userRow => {
      const membership = memberships.get(userRow.id);
      const row = userRow.subscriptions[0];
      let subscription: Subscription | null = null;
      if (membership?.source === 'subscription') {
        subscription = membership.subscription;
      } else if (membership?.source === 'sponsor' && row) {
        subscription = {
          ...row,
          ...membership.lifecycle,
          planId: membership.planId,
          planKey: membership.planKey,
          currentPeriodStart: membership.windowStart,
          currentPeriodEnd: membership.windowEnd,
        };
      }
      return {
        ...userRow,
        subscriptions: subscription ? [subscription] : [],
        unreadCount: 0,
        alertLink: null,
        membershipSource: membership?.source ?? 'none',
        subscription,
      };
    });
  });
}
