import type { MemberCaseFilter } from '@/lib/api/member-case-filters';
import { withMemberAcceptance } from '@/lib/privacy/require-member-acceptance';
import { getClaimsListV2 } from '@/server/domains/claims';
import type { ClaimStatusFilter } from '@/server/domains/claims/types';
import { CLAIM_STATUSES } from '@interdomestik/database/constants';
import * as Sentry from '@sentry/nextjs';
import { UnauthorizedError } from '@interdomestik/shared-auth';
import { NextResponse } from 'next/server';

const CLAIM_STATUS_FILTERS = ['active', 'draft', 'closed'] as const;

function parseStatusFilter(status: string | null): ClaimStatusFilter {
  return CLAIM_STATUS_FILTERS.includes(status as Exclude<ClaimStatusFilter, undefined>)
    ? (status as ClaimStatusFilter)
    : undefined;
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
    const memberBucket: Exclude<MemberCaseFilter, 'all'> | undefined =
      requestedStatus === 'your-turn' ||
      requestedStatus === 'office' ||
      requestedStatus === 'closed'
        ? requestedStatus
        : undefined;
    const memberExactStatus =
      !memberBucket && !status
        ? CLAIM_STATUSES.find(value => value === requestedStatus)
        : undefined;
    const search = searchParams.get('search') || undefined;

    try {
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
        claims: result.rows.map(c => ({
          ...c,
          createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
          updatedAt: c.updatedAt ? new Date(c.updatedAt).toISOString() : null,
        })),
        page: result.pagination.page,
        perPage: result.pagination.perPage,
        totalCount: result.pagination.totalCount,
        totalPages: result.pagination.totalPages,
        totals: result.totals,
        ...(memberView && { memberCounts: result.memberCounts }),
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
