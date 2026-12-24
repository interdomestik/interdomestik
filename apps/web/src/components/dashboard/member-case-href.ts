import { STATIC_CHILD_SEGMENTS, toLinkPathSegment } from '@/lib/link-path-segment';

/** The detail page of a case, or undefined for an id without an addressable detail URL. */
export function memberCaseHref(id: string) {
  const caseSegment = toLinkPathSegment(id, STATIC_CHILD_SEGMENTS.memberClaims);
  return caseSegment === null ? undefined : `/member/claims/${caseSegment}`;
}
