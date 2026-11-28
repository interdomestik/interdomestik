import { resolveTenantBoundary } from '@/app/api/tenant-boundary';
import { auth } from '@/lib/auth';
import { enforceRateLimit } from '@/lib/rate-limit';
import { guardSessionWrite } from '@/lib/safe-route.origins';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { isStaffOrHigher } from '@interdomestik/shared-auth';
import { NextResponse } from 'next/server';
import { submitAiReview } from './_core';

type ReviewAction = 'approve' | 'reject' | 'correct';

function isPrivilegedRole(role: string | null | undefined) {
  return role === 'admin' || isStaffOrHigher(role);
}

function isReviewAction(value: unknown): value is ReviewAction {
  return value === 'approve' || value === 'reject' || value === 'correct';
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const refused = guardSessionWrite(request, '/api/ai/reviews/[id]', 'application/json');
  if (refused) return refused;

  const limited = await enforceRateLimit({
    name: 'api/ai/reviews:post',
    limit: 15,
    windowSeconds: 60,
    headers: request.headers,
    productionSensitive: true,
  });
  if (limited) return limited;

  const session = await auth.api.getSession({ headers: request.headers });

  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const tenant = resolveTenantBoundary(session);
  if (!tenant.success) {
    return tenant.response;
  }

  if (!isPrivilegedRole(session.user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as {
    action?: unknown;
    correctedExtraction?: Record<string, unknown>;
  } | null;

  if (!body || !isReviewAction(body.action)) {
    return NextResponse.json({ error: 'Invalid review action' }, { status: 400 });
  }

  const authorized = await authorizeSessionTenant(request.headers);
  if (!authorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  const result = await submitAiReview({
    runId: id,
    authority: authorized.authority,
    reviewerId: session.user.id,
    reviewerRole: session.user.role,
    action: body.action,
    correctedExtraction: body.correctedExtraction,
  });

  if (result.kind === 'notFound') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  if (result.kind === 'unprocessable') {
    return NextResponse.json({ error: result.message }, { status: 422 });
  }

  return NextResponse.json(result.data);
}
