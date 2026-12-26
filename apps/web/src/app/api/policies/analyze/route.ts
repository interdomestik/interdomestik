import { ApiErrorCode } from '@/core-contracts';
import { enforceRateLimit } from '@/lib/rate-limit';
import { isAgent } from '@/lib/roles.core';
import { withMemberAcceptance } from '@/lib/privacy/require-member-acceptance';
import { guardSessionWrite } from '@/lib/safe-route.origins';
import type { AuthorizedSession } from '@/lib/tenant-authority.server';
import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { analyzePolicyCore } from './_core';
import { logPolicyUploadFailure, POLICY_UPLOAD_SERVER_ERROR } from './_errors';
import {
  emitPolicyExtractionRequestedService,
  markPolicyAnalysisRunDispatchFailedService,
  queuePolicyAnalysisService,
  uploadPolicyFileService,
} from './_services';

async function analyzePolicy(authorized: AuthorizedSession, req: Request) {
  const requestId = randomUUID();
  try {
    const headersList = req.headers;
    const limit = await enforceRateLimit({
      name: 'api:policy-analyze',
      limit: 5,
      windowSeconds: 60,
      headers: headersList,
      contentFreeTelemetry: true,
      productionSensitive: true,
    });
    if (limit) return limit;

    if (isAgent(authorized.session.user.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const formData = await req.formData();
    const file = formData.get('file') as File;
    const arrayBuffer = await file?.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer || []); // Handle null safely

    const result = await analyzePolicyCore({
      file,
      buffer,
      requestId,
      session: {
        userId: authorized.session.user.id,
        authority: authorized.authority,
      },
      deps: {
        uploadFile: uploadPolicyFileService,
        queuePolicyAnalysis: queuePolicyAnalysisService,
        emitRequestedRun: emitPolicyExtractionRequestedService,
        markRunDispatchFailed: markPolicyAnalysisRunDispatchFailedService,
      },
    });

    if (result.ok) {
      return NextResponse.json(result.data, { status: 202 });
    }

    // Map Error Codes to HTTP Status
    const statusMap: Record<ApiErrorCode, number> = {
      BAD_REQUEST: 400,
      PAYLOAD_TOO_LARGE: 413,
      UNPROCESSABLE_ENTITY: 422,
      TIMEOUT: 504,
      INTERNAL_ERROR: 500,
      UNAUTHORIZED: 401,
      FORBIDDEN: 403,
      NOT_FOUND: 404,
      CONFLICT: 409,
      RATE_LIMIT: 429,
    };

    const status = statusMap[result.code] || 500;
    const message = status >= 500 ? POLICY_UPLOAD_SERVER_ERROR : result.message;
    return NextResponse.json({ error: message ?? POLICY_UPLOAD_SERVER_ERROR }, { status });
  } catch (error: unknown) {
    logPolicyUploadFailure('request', error, { requestId });
    return NextResponse.json({ error: POLICY_UPLOAD_SERVER_ERROR }, { status: 500 });
  }
}

export const POST = withMemberAcceptance(analyzePolicy, {
  preflight: request => guardSessionWrite(request, '/api/policies/analyze', 'multipart/form-data'),
  onError: error => {
    logPolicyUploadFailure('admission', error);
    return NextResponse.json({ error: POLICY_UPLOAD_SERVER_ERROR }, { status: 500 });
  },
});
