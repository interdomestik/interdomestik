'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import {
  useOpenedFromListQuery,
  useOpenedFromListSearch,
} from '@/components/shared/list-return-context';
import {
  buildSupportHandoffsHref,
  readSupportHandoffFilters,
} from '@/app/[locale]/(staff)/staff/support-handoffs/support-handoff-filters';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import type { ListReturnPolicy } from '@/lib/list-return-context';

/**
 * Back-link from a staff claim to the queue: the plain queue route, plus the queue's filters and
 * page when this tab opened the claim from the queue (read from the tab's own history).
 */
export function StaffQueueBackLink({
  children,
  claimId,
  className,
  locale,
  policy,
  role,
  handoffsLabel,
}: Readonly<{
  children: React.ReactNode;
  claimId: string;
  className: string;
  locale: string;
  policy: ListReturnPolicy;
  role?: string | null;
  handoffsLabel?: string;
}>) {
  const href = `/${locale}/staff/claims`;
  // The same encoded segment the queue row links to; an unaddressable id has no return context.
  const caseSegment = toLinkPathSegment(claimId);
  const detailPath = caseSegment === null ? null : `/staff/claims/${caseSegment}`;
  const query = useOpenedFromListQuery({
    listPath: '/staff/claims',
    detailPath,
    policy,
  });
  const handoffSearch = useOpenedFromListSearch({
    listPath: '/staff/support-handoffs',
    detailPath,
    fromReferrer: true,
  });
  const queueHref = query ? `${href}?${query}` : href;
  const backHref =
    handoffSearch === null ? queueHref : `/${locale}${handoffHref(handoffSearch, role)}`;

  return (
    <Link className={className} data-testid="staff-claim-workspace-back" href={backHref}>
      <ArrowLeft aria-hidden="true" className="me-2 size-4 shrink-0" />
      {handoffSearch !== null && handoffsLabel ? handoffsLabel : children}
    </Link>
  );
}

function handoffHref(search: string, role: string | null | undefined) {
  const params = new URLSearchParams(search);
  const keys = ['assigned', 'attention', 'claim', 'search', 'status', 'urgency'];
  const values = Object.fromEntries(keys.map(key => [key, params.get(key) ?? undefined]));
  return buildSupportHandoffsHref(readSupportHandoffFilters(values, role));
}
