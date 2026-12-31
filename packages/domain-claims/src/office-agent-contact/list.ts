import type { TenantTransaction } from '@interdomestik/database';
import { officeAgentContactRequests as requests, user } from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, desc, eq, isNull, sql, type SQL } from 'drizzle-orm';

import { officeContactAttribution } from './attribution-predicate';
import { actorStillCurrent, resolveContactActor, resolveOfficeCase } from './authority';
import {
  agentContactListSchema,
  agentContactRequestDto,
  deniedContact,
  deniedContactContext,
  officeContactListSchema,
  type AgentContactListInput,
  type OfficeContactListInput,
} from './contracts';
import { runContactTransaction } from './transaction';

const pageSize = 20;

async function resolveCursor(tx: TenantTransaction, scope: SQL, cursor?: string) {
  if (!cursor) return undefined;
  // Keep PostgreSQL timestamp precision for ordering, including rows in the same millisecond.
  // db-access-guard: tenant-scoped -- reason: the cursor is resolved within the same caller and request scope as the list.
  const [anchor] = await tx
    .select({ id: requests.id, createdAt: sql<string>`${requests.createdAt}::text` })
    .from(requests)
    .where(and(scope, eq(requests.id, cursor)));
  return anchor ?? null;
}

function page<Row, Dto>(rows: Array<Row & { id: string }>, project: (row: Row) => Dto) {
  const visible = rows.slice(0, pageSize);
  const nextCursor = rows.length > pageSize ? (visible.at(-1)?.id ?? null) : null;
  return {
    success: true,
    data: { requests: visible.map(row => project(row)), nextCursor },
  } as const;
}

export async function listOpenAgentContactRequests(
  authority: TenantAuthority,
  input: AgentContactListInput
) {
  const actor = resolveContactActor(authority, 'agent');
  const parsed = agentContactListSchema.safeParse(input);
  if (!actor || !parsed.success) return deniedContact;

  return runContactTransaction(authority, async tx => {
    if (!(await actorStillCurrent(tx, actor, false))) return deniedContact;
    const scope = withTenant(
      actor.tenantId,
      requests.tenantId,
      and(
        eq(requests.agentId, actor.userId),
        isNull(requests.outcome),
        officeContactAttribution(tx)
      )
    )!;
    const after = await resolveCursor(tx, scope, parsed.data.cursor);
    if (after === null) return deniedContact;
    // db-access-guard: tenant-scoped -- reason: select only the profile of each currently sole attributed member, in the agent's own tenant.
    const rows = await tx
      .select({ id: requests.id, name: user.name, email: user.email })
      .from(requests)
      .innerJoin(user, and(eq(user.id, requests.memberId), eq(user.tenantId, requests.tenantId)))
      .where(
        and(
          scope,
          after &&
            sql`(${requests.createdAt}, ${requests.id}) < (${after.createdAt}::timestamptz, ${after.id})`
        )
      )
      .orderBy(desc(requests.createdAt), desc(requests.id))
      .limit(pageSize + 1);
    return page(rows, agentContactRequestDto);
  });
}

export async function listOfficeAgentContactRequests(
  authority: TenantAuthority,
  input: OfficeContactListInput
) {
  const actor = resolveContactActor(authority, 'office');
  const parsed = officeContactListSchema.safeParse(input);
  if (!actor || !parsed.success) return deniedContact;
  return runContactTransaction(authority, async tx => {
    // The row policy can admit a request through another eligible case for the same member.
    // Keep this exact case, actor and branch valid until both scoped reads have completed.
    const office = await resolveOfficeCase(tx, actor, parsed.data.caseId, 'share');
    if (!office) return deniedContact;
    const scope = withTenant(
      actor.tenantId,
      requests.tenantId,
      and(eq(requests.memberId, office.memberId), eq(requests.officeBranchId, office.branchId))
    )!;
    const after = await resolveCursor(tx, scope, parsed.data.cursor);
    if (after === null) return deniedContactContext;
    // db-access-guard: tenant-scoped -- reason: the authorized case supplies this tenant's member and office branch.
    const rows = await tx
      .select({
        id: requests.id,
        outcome: requests.outcome,
        note: requests.outcomeNote,
        createdAt: requests.createdAt,
        completedAt: requests.completedAt,
        attributed: sql<boolean>`${officeContactAttribution(tx)}`,
      })
      .from(requests)
      .where(
        and(
          scope,
          after &&
            sql`(${requests.createdAt}, ${requests.id}) < (${after.createdAt}::timestamptz, ${after.id})`
        )
      )
      .orderBy(desc(requests.createdAt), desc(requests.id))
      .limit(pageSize + 1);
    return page(rows, row => {
      const pendingStatus = row.attributed ? 'open' : 'attribution_changed';
      const status: 'contacted' | 'not_found' | 'open' | 'attribution_changed' =
        row.outcome === 'contacted' || row.outcome === 'not_found' ? row.outcome : pendingStatus;
      return {
        id: row.id,
        status,
        note: row.note,
        createdAt: row.createdAt.toISOString(),
        completedAt: row.completedAt?.toISOString() ?? null,
      };
    });
  });
}
