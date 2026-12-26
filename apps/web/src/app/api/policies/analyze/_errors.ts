import { failureDiagnostics } from '@/lib/observability/failure-diagnostics';
import * as Sentry from '@sentry/nextjs';
import { randomUUID } from 'node:crypto';

export const POLICY_UPLOAD_SERVER_ERROR = 'Server error';

type FailureStage = 'admission' | 'request' | 'storage' | 'queue' | 'dispatch' | 'dispatch-status';

/** The log gets labels only; Sentry gets the error through its privacy filter. */
export function logPolicyUploadFailure(
  stage: FailureStage,
  error: unknown,
  { requestId, runId }: { requestId: string; runId?: string } = { requestId: randomUUID() }
) {
  Sentry.captureException(error);
  console.error('[policy-upload] Internal failure', {
    stage,
    ...failureDiagnostics(error),
    requestId,
    ...(runId === undefined ? {} : { runId }),
  });
}
