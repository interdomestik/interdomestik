import { Link } from '@/i18n/routing';
import { STATIC_CHILD_SEGMENTS, toLinkPathSegment } from '@/lib/link-path-segment';

import { OUTLINED_LINK, PRIMARY_LINK } from './member-portal-link-styles';

/**
 * The link from a case summary to its detail page. An id without an addressable detail URL keeps
 * its summary but gets no link.
 */
export function caseEntryLink({
  id,
  isMemberAction,
  label,
  referenceValue,
}: Readonly<{ id: string; isMemberAction: boolean; label: string; referenceValue: string }>) {
  const caseSegment = toLinkPathSegment(id, STATIC_CHILD_SEGMENTS.memberClaims);
  if (caseSegment === null) return false;
  const linkStyle = isMemberAction ? PRIMARY_LINK : OUTLINED_LINK;
  return (
    <Link
      className={`${linkStyle} w-full scroll-my-32 max-sm:min-h-14 sm:w-fit`}
      href={`/member/claims/${caseSegment}`}
    >
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {label} {referenceValue}
      </span>
      <span aria-hidden="true" className="shrink-0 text-lg leading-none">
        →
      </span>
    </Link>
  );
}
