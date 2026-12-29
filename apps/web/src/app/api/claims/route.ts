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
    if (searchParams.getAll('scope').includes('agent_queue')) {
      return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
    }
    const { page, statusFilter, search } = parseClaimsListAddress(searchParams);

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
      const message = error instanceof Error ? error.message : 'Internal Server Error';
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
