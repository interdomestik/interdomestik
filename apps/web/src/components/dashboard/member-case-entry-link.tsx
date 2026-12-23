import { ArrowRight } from 'lucide-react';

import { Link } from '@/i18n/routing';
import { STATIC_CHILD_SEGMENTS, toLinkPathSegment } from '@/lib/link-path-segment';

import styles from './member-home.module.css';

/** The detail page of a case, or null for an id without an addressable detail URL. */
export function memberCaseHref(id: string) {
  const caseSegment = toLinkPathSegment(id, STATIC_CHILD_SEGMENTS.memberClaims);
  return caseSegment === null ? null : `/member/claims/${caseSegment}`;
}

/**
 * The link from a case summary to its detail page; the whole row is its target. Without a detail
 * URL the summary stays and gets no link.
 */
export function caseEntryLink({
  id,
  label,
  referenceValue,
}: Readonly<{ id: string; label: string; referenceValue: string }>) {
  const href = memberCaseHref(id);
  if (href === null) return false;
  return (
    <Link className={styles.rowLink} href={href}>
      <span className="sr-only">
        {label} {referenceValue}
      </span>
      <ArrowRight aria-hidden="true" />
    </Link>
  );
}
