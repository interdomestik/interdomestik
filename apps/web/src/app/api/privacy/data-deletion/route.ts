import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { getClientMetadata, safeJson } from '@/app/api/request-guard';
import { auth } from '@/lib/auth';
import { guardSessionWrite, requireRouteContentType } from '@/lib/safe-route.origins';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { MissingTenantError } from '@interdomestik/shared-auth';

import { requestDataDeletionCore } from './_core';

const requestBodySchema = z.preprocess(
  value => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
  },
  z.object({ reason: z.string().nullable().optional() }).passthrough()
);

async function isUntypedBodyEmpty(request: Request): Promise<boolean> {
  const { body } = request;
  if (!body) return true;
  if (request.bodyUsed || body.locked) return false;
  const reader = body.getReader();
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return true;
      if (chunk.value.byteLength > 0) return false;
    }
  } catch {
    return false;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: NextRequest) {
  const refused = guardSessionWrite(request, '/api/privacy/data-deletion');
  if (refused) return refused;

  const hasContentType = request.headers.has('Content-Type');
  const unsupportedMedia = requireRouteContentType(request, 'application/json');
  if (hasContentType && unsupportedMedia) return unsupportedMedia;

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let reason: string | null | undefined;
  if (hasContentType) {
    const parsed = await safeJson(request, requestBodySchema, {
      allowEmptyBody: true,
      emptyBody: {},
      invalidJsonData: {},
    });
    if (!parsed.ok) return parsed.response;
    reason = parsed.data.reason;
  } else if (unsupportedMedia && !(await isUntypedBodyEmpty(request))) {
    return unsupportedMedia;
  }

  const clientMetadata = getClientMetadata(request.headers);
  const user = session.user as {
    id?: string;
    role?: string | null;
  };

  // A session without a tenant gets the core's "Missing tenantId" response, as before.
  let authority: TenantAuthority | null = null;
  try {
    authority = (await authorizeSessionTenant(request.headers))?.authority ?? null;
  } catch (error) {
    if (!(error instanceof MissingTenantError)) throw error;
  }

  const result = await requestDataDeletionCore({
    userId: user.id || '',
    authority,
    actorRole: user.role ?? null,
    reason,
    ipAddress: clientMetadata.ipAddress,
    userAgent: clientMetadata.userAgent,
  });

  return NextResponse.json(result.body, { status: result.status });
}
