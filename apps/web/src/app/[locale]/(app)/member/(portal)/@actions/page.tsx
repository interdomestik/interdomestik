import { Suspense } from 'react';

import { PortalMembershipRegion } from '@/components/dashboard/member-portal-membership';
import { MemberPortalRegionBoundary } from '@/components/dashboard/member-portal-region-boundary';
import {
  PortalActionsRegion,
  PortalCasesRegion,
} from '@/components/dashboard/member-portal-runtime';
import { Skeleton } from '@interdomestik/ui';

import { getMemberPortalContext } from '../portal-context';

const REQUESTS_UNREAD = Promise.resolve({ ok: false } as const);

export default async function MemberActionsSlot({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>) {
  const { locale: requested } = await params;
  const context = await getMemberPortalContext(requested);
  if (!context.ok) return null;
  const { caseTask, copy, locale, membershipTask, memberTurnTask } = context;
  const cases = { copy, locale, promise: caseTask };
  return (
    <>
      <Suspense fallback={<Skeleton aria-hidden="true" className="h-32 rounded-sheet" />}>
        <PortalMembershipRegion copy={copy} locale={locale} promise={membershipTask} />
      </Suspense>
      <div data-testid="member-home-case-list">
        <Suspense
          fallback={<MemberPortalRegionBoundary copy={copy.regions.case} state="loading" />}
        >
          {/* The existing list stays usable while request ownership is loading. */}
          <Suspense fallback={<PortalCasesRegion {...cases} turnPromise={REQUESTS_UNREAD} />}>
            <PortalCasesRegion {...cases} turnPromise={memberTurnTask} />
          </Suspense>
        </Suspense>
      </div>
      <Suspense>
        <PortalActionsRegion
          {...cases}
          canDraft={context.canDraft}
          membershipPromise={membershipTask}
          turnPromise={memberTurnTask}
        />
      </Suspense>
    </>
  );
}
