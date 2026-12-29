'use client';

import { useTranslations } from 'next-intl';
import { useContext } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

import { BranchHomeReturnContext } from '@/components/admin/branch-home-return';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { useOpenedFromListQuery } from '@/components/shared/list-return-context';
import { sanitizeListQuery } from '@/lib/list-return-context';

import { ADMIN_CLAIMS_RETURN_POLICY } from '../../lib/claims-list-return';
import type { NextActionsResult } from '../../components/detail/getNextActions';
import type { ClaimOpsDetail } from '../../types';
import { ClaimHeaderBreadcrumb } from './ClaimHeaderBreadcrumb';
import { ClaimHeaderSummary } from './ClaimHeaderSummary';
import { buildAdminUserProfileHref } from './claim-header-links';

interface ClaimHeaderProps {
  claim: ClaimOpsDetail;
  nextActions: NextActionsResult;
  showAssignee?: boolean;
  locale: string;
}

function resolveRouteLocale(pathname: string | null, fallbackLocale: string): string {
  const routeLocale = pathname?.split('/')[1];
  if (routeLocale && ['en', 'sq', 'mk', 'sr', 'de'].includes(routeLocale)) {
    return routeLocale;
  }

  return fallbackLocale;
}

export function ClaimHeader({
  claim,
  showAssignee = false,
  locale,
}: Readonly<Omit<ClaimHeaderProps, 'nextActions'>>) {
  const branchHome = useContext(BranchHomeReturnContext);
  const tOffice = useTranslations('nav.office');
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const memberProfileHref = buildAdminUserProfileHref(claim.memberId, searchParams);
  const activeLocale = resolveRouteLocale(pathname, locale);
  // The list view this tab opened the claim from (allow-listed), read from the tab's history.
  // The detail path is the same canonical encoded segment the lists link to; none for an
  // unlinkable id, which the lists render without a link.
  const claimSegment = toLinkPathSegment(claim.id);
  const openedFromQuery = useOpenedFromListQuery({
    listPath: '/admin/claims',
    detailPath: claimSegment === null ? null : `/admin/claims/${claimSegment}`,
    policy: ADMIN_CLAIMS_RETURN_POLICY,
  });

  // Back to the list: the view this tab opened the claim from, else list filters carried on this
  // claim's own URL. Both pass the same allow-list (enum filters and page; never a search, a view
  // or a detail-only param), on first paint as well as after mount.
  const createBackUrl = () => {
    const query =
      openedFromQuery ?? sanitizeListQuery(searchParams.toString(), ADMIN_CLAIMS_RETURN_POLICY);
    return query ? `/admin/claims?${query}` : '/admin/claims';
  };

  const branchReturn = openedFromQuery === null ? branchHome : undefined;

  return (
    <div className="sticky top-0 z-10 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 border-b pb-4 pt-2 -mx-4 px-4 sm:-mx-8 sm:px-8 mb-6 transition-all">
      <div className="flex flex-col gap-4">
        <ClaimHeaderBreadcrumb
          claim={claim}
          backHref={branchReturn ?? createBackUrl()}
          backLabel={branchReturn ? tOffice('myBranch') : undefined}
          memberProfileHref={memberProfileHref}
          activeLocale={activeLocale}
        />

        <ClaimHeaderSummary
          claim={claim}
          showAssignee={showAssignee}
          memberProfileHref={memberProfileHref}
          activeLocale={activeLocale}
        />
      </div>
    </div>
  );
}
