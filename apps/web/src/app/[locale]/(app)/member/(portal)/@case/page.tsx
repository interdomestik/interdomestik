import { Suspense } from 'react';

import { MemberPortalRegionBoundary } from '@/components/dashboard/member-portal-region-boundary';
import { MemberTurnRegion } from '@/components/dashboard/member-turn-region';
import { PortalCasesRegion } from '@/components/dashboard/member-portal-runtime';

import { getMemberPortalContext } from '../portal-context';

export default async function MemberCaseSlot({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>) {
  const { locale } = await params;
  const context = await getMemberPortalContext(locale);
  if (!context.ok) return null;
  return (
    <div className="grid min-w-0 gap-4 sm:gap-5">
      <Suspense fallback={<p role="status">{context.memberTurnCopy.loading}</p>}>
        <MemberTurnRegion
          copy={context.memberTurnCopy}
          locale={context.locale}
          promise={context.memberTurnTask}
          retry={context.copy.membershipStatus.retry}
        />
      </Suspense>
      <Suspense
        fallback={<MemberPortalRegionBoundary copy={context.copy.regions.case} state="loading" />}
      >
        <PortalCasesRegion copy={context.copy} promise={context.caseTask} />
      </Suspense>
    </div>
  );
}
