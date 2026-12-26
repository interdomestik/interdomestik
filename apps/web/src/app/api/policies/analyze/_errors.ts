import { classifyRetryError, type RetryErrorKind } from '@/lib/reliability/error-classifier';
import { describeServerError } from '@interdomestik/domain-communications/server-error';
import * as Sentry from '@sentry/nextjs';
import { randomUUID } from 'node:crypto';

export const POLICY_UPLOAD_SERVER_ERROR = 'Server error';

type FailureStage = 'admission' | 'request' | 'storage' | 'queue' | 'dispatch' | 'dispatch-status';

type FailureLabels = { kind: RetryErrorKind; name: string; code?: string; status?: number };

/** What leads to the fault without its text: kind, class, SQLSTATE or network code, HTTP status. */
function failureLabels(error: unknown): FailureLabels {
  try {
    const status = (error as { status?: unknown } | null | undefined)?.status;
    return {
      kind: classifyRetryError(error).kind,
      ...describeServerError(error),
      ...(typeof status === 'number' && status >= 400 && status <= 599 ? { status } : {}),
    };
  } catch {
    // Some dependency errors cannot be inspected safely. The stage still identifies the failure.
    return { kind: 'unknown', name: 'UnknownError' };
  }
}

/** The log gets labels only; Sentry gets the error through its privacy filter. */
export function logPolicyUploadFailure(
  stage: FailureStage,
  error: unknown,
  { requestId, runId }: { requestId: string; runId?: string } = { requestId: randomUUID() }
) {
  Sentry.captureException(error);
  console.error('[policy-upload] Internal failure', {
    stage,
    ...failureLabels(error),
    requestId,
    ...(runId === undefined ? {} : { runId }),
  });
}
