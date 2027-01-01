import { actionFailure, markTargetRefused } from '@/lib/safe-action';

export function registerActionFailure(result: { code: string; refusedDocumentId?: string }) {
  if (result.code === 'forbidden') {
    return actionFailure('FORBIDDEN', undefined, { conceal: 'NOT_FOUND' });
  }
  const failure = actionFailure(result.code);
  return result.refusedDocumentId === undefined
    ? failure
    : markTargetRefused(failure, { type: 'document', id: result.refusedDocumentId });
}
