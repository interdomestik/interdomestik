import { branches, claims, user } from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { claimLifecycleStatusSql } from '@interdomestik/domain-claims/claims/lifecycle-read-sql';
import { memberPendingInformationRequests } from '@interdomestik/domain-claims/claims/member-pending-information-request';
import { UnauthorizedError } from '@interdomestik/shared-auth';
import { asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';
import { buildClaimsQuery, type ClaimsQueryRow } from './queries';
import {
  CLOSED_STATUSES,
  DRAFT_STATUSES,
  IN_PROGRESS_STATUSES,
  type ClaimsListV2Filters,
} from './types';

const legacyStatuses = {
  draft: DRAFT_STATUSES,
  active: IN_PROGRESS_STATUSES,
  closed: CLOSED_STATUSES,
};

export function getMemberCasesQuery(authority: TenantAuthority, filters: ClaimsListV2Filters) {
  return withTenantAuthority(authority, async tx => {
    const requests = memberPendingInformationRequests(tx, authority)?.as('pending_requests');
    if (!requests) throw new UnauthorizedError();
    // Compose the CTEs without a transaction capability. Only the final statement executes.
    const query = new QueryBuilder();
    const nextRequest = query
      .select({
        id: requests.requestId,
        what: requests.requestedInformation,
        dueAt: requests.dueAt,
      })
      .from(requests)
      .where(eq(requests.claimId, claims.id))
      .orderBy(asc(requests.dueAt), asc(requests.requestId))
      .limit(1)
      .as('next_request');

    const { where, joinUser, joinBranch } = buildClaimsQuery({
      ...filters,
      statusFilter: undefined,
    });
    const status = claimLifecycleStatusSql();
    const bucket = sql<string>`case
      when ${inArray(status, CLOSED_STATUSES)} then 'closed'
      when ${inArray(status, DRAFT_STATUSES)} then 'draft'
      when ${nextRequest.id} is not null then 'your-turn'
      else 'office' end`;
    const cases = query.$with('member_cases').as(
      query
        .select({
          id: claims.id,
          createdAt: claims.createdAt,
          updatedAt: claims.updatedAt,
          status: status.as('case_status'),
          bucket: bucket.as('case_bucket'),
          what: nextRequest.what,
          dueAt: nextRequest.dueAt,
        })
        .from(claims)
        .leftJoin(user, joinUser)
        .leftJoin(branches, joinBranch)
        .leftJoinLateral(nextRequest, sql`true`)
        .where(where)
    );

    const { page = 1, perPage = 10, memberBucket, memberExactStatus, statusFilter } = filters;
    const selectedCases = memberBucket
      ? eq(cases.bucket, memberBucket)
      : memberExactStatus
        ? eq(cases.status, memberExactStatus)
        : statusFilter
          ? inArray(cases.status, legacyStatuses[statusFilter])
          : undefined;
    const counts = query.$with('member_case_counts').as(
      query
        .select({
          all: count().as('all_count'),
          matching: count(sql`case when ${selectedCases ?? sql`true`} then 1 end`).as(
            'matching_count'
          ),
          waiting: count(sql`case when ${cases.bucket} = 'your-turn' then 1 end`).as(
            'waiting_count'
          ),
          office: count(sql`case when ${cases.bucket} = 'office' then 1 end`).as('office_count'),
          closed: count(sql`case when ${cases.bucket} = 'closed' then 1 end`).as('closed_count'),
          draft: count(sql`case when ${cases.bucket} = 'draft' then 1 end`).as('draft_count'),
        })
        .from(cases)
    );
    const order = [
      desc(sql`${cases.bucket} = 'your-turn'`),
      asc(sql`case when ${cases.bucket} = 'your-turn' then ${cases.dueAt} end`),
      desc(cases.createdAt),
      desc(cases.updatedAt),
      asc(cases.id),
    ];
    const selected = query.$with('member_case_page').as(
      query
        .select({
          id: cases.id,
          what: sql<
            string | null
          >`case when ${cases.bucket} = 'your-turn' then ${cases.what} end`.as('requested_what'),
          position: sql<number>`row_number() over (order by ${sql.join(order, sql`, `)})`.as(
            'case_position'
          ),
        })
        .from(cases)
        .where(selectedCases)
        .orderBy(...order)
        .limit(perPage)
        .offset((page - 1) * perPage)
    );

    // Counts are on the left so an empty or out-of-range page still returns every count.
    // db-access-guard: tenant-scoped -- reason: all returned claims join the same own-case relation
    const result = await tx
      .with(cases, counts, selected)
      .select({
        claim: claims,
        claimant: { name: user.name, email: user.email },
        what: selected.what,
        all: counts.all,
        matching: counts.matching,
        waiting: counts.waiting,
        office: counts.office,
        closed: counts.closed,
        draft: counts.draft,
      })
      .from(counts)
      .leftJoin(selected, sql`true`)
      .leftJoin(claims, eq(claims.id, selected.id))
      .leftJoin(user, eq(user.id, claims.userId))
      .orderBy(selected.position);

    const first = result[0];
    if (!first) throw new Error('Member case counts missing');
    const rows: (ClaimsQueryRow & { requestedInformation: string | null })[] = [];
    for (const { claim, claimant, what } of result) {
      if (!claim) continue;
      rows.push({
        claim,
        claimant,
        staff: null,
        branch: null,
        assignedAt: claim.assignedAt,
        unreadCount: 0,
        requestedInformation: what,
      });
    }
    return {
      rows,
      facets: {
        total: first.all,
        matching: first.matching,
        active: first.office + first.waiting,
        draft: first.draft,
        closed: first.closed,
      },
      memberCounts: {
        all: first.all,
        'your-turn': first.waiting,
        office: first.office,
        closed: first.closed,
      },
    };
  });
}
