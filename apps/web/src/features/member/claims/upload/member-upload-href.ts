import { memberCaseHref } from '@/components/dashboard/member-case-href';

/** The upload page of a case, for the office's request when one is named. */
export function memberUploadHref(claimId: string, requestId?: string): string | undefined {
  const caseHref = memberCaseHref(claimId);
  if (!caseHref) return undefined;
  const query = requestId ? `?request=${encodeURIComponent(requestId)}` : '';
  return `${caseHref}/upload${query}`;
}

/** The confirmation of one stored document; the page reads it from the server. */
export function memberUploadReceivedHref(claimId: string, documentId: string): string | undefined {
  const caseHref = memberCaseHref(claimId);
  return caseHref && `${caseHref}/upload/received/${encodeURIComponent(documentId)}`;
}
