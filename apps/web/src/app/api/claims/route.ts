import {
  MEMBER_STATUS_OPTIONS,
  type MemberCaseFilter,
  type MemberNextRequest,
} from '@/lib/api/member-case-filters';
import { withMemberAcceptance } from '@/lib/privacy/require-member-acceptance';
import { getClaimsListV2 } from '@/server/domains/claims';
import { memberListViewer } from '@/server/domains/claims/member-list-viewer';
import type { ClaimStatusFilter } from '@/server/domains/claims/types';
import * as Sentry from '@sentry/nextjs';
import { UnauthorizedError } from '@interdomestik/shared-auth';
import { NextResponse } from 'next/server';

const CLAIM_STATUS_FILTERS = ['active', 'draft', 'closed'] as const;

function parseStatusFilter(status: string | null): ClaimStatusFilter {
  return CLAIM_STATUS_FILTERS.includes(status as Exclude<ClaimStatusFilter, undefined>)
    ? (status as ClaimStatusFilter)
    : undefined;
}

function parseMemberBucket(
  requestedStatus: string | null
): Exclude<MemberCaseFilter, 'all'> | undefined {
  return requestedStatus === 'your-turn' ||
    requestedStatus === 'office' ||
    requestedStatus === 'closed'
    ? requestedStatus
    : undefined;
}

function serializeClaimRow(
  claim: Awaited<ReturnType<typeof getClaimsListV2>>['rows'][number],
  memberView: boolean
) {
  const row = {
    ...claim,
    createdAt: claim.createdAt ? new Date(claim.createdAt).toISOString() : null,
    updatedAt: claim.updatedAt ? new Date(claim.updatedAt).toISOString() : null,
  };
  if (!memberView) return row;

  const { requestedInformation, ...memberRow } = row;
  return { ...memberRow, waitingForMember: typeof requestedInformation === 'string' };
}

function serializeNextRequest(request: MemberNextRequest<Date> | null | undefined) {
  if (!request) return null;
  const { claimId, requestId, requestedInformation, dueAt } = request;
  return { claimId, requestId, requestedInformation, dueAt: dueAt.toISOString() };
}

export const GET = withMemberAcceptance(
  async (authorized, request) => {
    Sentry.setTag('slo_alert', 'd07.api.claims.latency');

    const { searchParams } = new URL(request.url);
    if (searchParams.getAll('scope').includes('agent_queue')) {
      return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
    }
    const page = Number(searchParams.get('page')) || 1;
    const requestedStatus = searchParams.get('status');
    const status = parseStatusFilter(requestedStatus);
    const memberView = searchParams.get('memberView') === '1';
    const memberBucket = parseMemberBucket(requestedStatus);
    const memberExactStatus =
      !memberBucket && !status
        ? Object.values(MEMBER_STATUS_OPTIONS).find(value => value === requestedStatus)
        : undefined;
    const search = searchParams.get('search') || undefined;

    try {
      const viewer = memberView ? memberListViewer(authorized.session.user) : undefined;
      const result = await getClaimsListV2(authorized, {
        page,
        perPage: 10,
        statusFilter: status,
        search,
        ...(memberView && {
          memberView,
          memberBucket,
          ...(memberExactStatus && { memberExactStatus }),
        }),
      });

      return NextResponse.json({
        success: true,
        claims: result.rows.map(claim => serializeClaimRow(claim, memberView)),
        page: result.pagination.page,
        perPage: result.pagination.perPage,
        totalCount: result.pagination.totalCount,
        totalPages: result.pagination.totalPages,
        totals: result.totals,
        ...(memberView && {
          viewer,
          memberCounts: result.memberCounts,
          nextRequest: serializeNextRequest(result.nextRequest),
        }),
      });
    } catch (error: unknown) {
      if (error instanceof UnauthorizedError) {
        return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
      }
      if (!memberView) console.error('Claims V2 API Error:', error);
      const message =
        !memberView && error instanceof Error ? error.message : 'Internal Server Error';
      return NextResponse.json(
        {
          success: false,
          error: message,
        },
        { status: 500 }
      );
    }
  },
  { rateLimit: { name: 'api/claims', limit: 60, windowSeconds: 60, productionSensitive: true } }
);
