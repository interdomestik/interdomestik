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

async function requireDeletionContentType(request: Request): Promise<Response | null> {
  const refusal = requireRouteContentType(request, 'application/json');
  if (!refusal || request.headers.has('Content-Type')) return refusal;

  const { body } = request;
  if (!body) return null;
  if (request.bodyUsed || body.locked) return refusal;
  const reader = body.getReader();
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return null;
      if (chunk.value.byteLength > 0) return refusal;
    }
  } catch {
    return refusal;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: NextRequest) {
  const refused = guardSessionWrite(request, '/api/privacy/data-deletion');
  if (refused) return refused;

  const unsupportedMedia = await requireDeletionContentType(request);
  if (unsupportedMedia) return unsupportedMedia;

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  let reason: string | null | undefined;
  if (request.headers.has('Content-Type')) {
    const parsed = await safeJson(request, requestBodySchema, {
      allowEmptyBody: true,
      emptyBody: {},
      invalidJsonData: {},
    });
    if (!parsed.ok) return parsed.response;
    reason = parsed.data.reason;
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
