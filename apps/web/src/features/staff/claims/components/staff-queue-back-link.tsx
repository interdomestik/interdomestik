'use client';

import Link from 'next/link';

import { useOpenedFromListQuery } from '@/components/shared/list-return-context';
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
}: Readonly<{
  children: React.ReactNode;
  claimId: string;
  className: string;
  locale: string;
  policy: ListReturnPolicy;
}>) {
  const href = `/${locale}/staff/claims`;
  const query = useOpenedFromListQuery({
    listPath: '/staff/claims',
    detailPath: `/staff/claims/${claimId}`,
    policy,
  });
  return (
    <Link
      className={className}
      data-testid="staff-claim-workspace-back"
      href={query ? `${href}?${query}` : href}
    >
      {children}
    </Link>
  );
}
