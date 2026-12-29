import { parseClaimsListAddress } from '@/lib/api/claims-list-address';
import { withMemberAcceptance } from '@/lib/privacy/require-member-acceptance';
import { getClaimsListV2 } from '@/server/domains/claims';
import * as Sentry from '@sentry/nextjs';
import { UnauthorizedError } from '@interdomestik/shared-auth';
import { NextResponse } from 'next/server';

function serializeClaimRow(claim: Awaited<ReturnType<typeof getClaimsListV2>>['rows'][number]) {
  return {
    ...claim,
    createdAt: claim.createdAt ? new Date(claim.createdAt).toISOString() : null,
    updatedAt: claim.updatedAt ? new Date(claim.updatedAt).toISOString() : null,
  };
}

export const GET = withMemberAcceptance(
  async (authorized, request) => {
    Sentry.setTag('slo_alert', 'd07.api.claims.latency');

    const { searchParams } = new URL(request.url);
    if (
      searchParams.getAll('scope').includes('agent_queue') ||
      searchParams.get('memberView') === '1'
    ) {
      return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
    }
    const page = Number(searchParams.get('page')) || 1;
    const { statusFilter, search } = parseClaimsListAddress(searchParams);

    try {
      const result = await getClaimsListV2(authorized, { page, perPage: 10, statusFilter, search });

      return NextResponse.json({
        success: true,
        claims: result.rows.map(serializeClaimRow),
        page: result.pagination.page,
        perPage: result.pagination.perPage,
        totalCount: result.pagination.totalCount,
        totalPages: result.pagination.totalPages,
        totals: result.totals,
      });
    } catch (error: unknown) {
      if (error instanceof UnauthorizedError) {
        return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
      }
      console.error('Claims V2 API Error:', error);
      return NextResponse.json(
        {
          success: false,
          error: 'Internal Server Error',
        },
        { status: 500 }
      );
    }
  },
  { rateLimit: { name: 'api/claims', limit: 60, windowSeconds: 60, productionSensitive: true } }
);
