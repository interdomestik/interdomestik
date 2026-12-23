import { Suspense } from 'react';

import { MemberCaseFocus } from '@/components/dashboard/member-case-focus';
import styles from '@/components/dashboard/member-home.module.css';
import { MemberPortalRegionBoundary } from '@/components/dashboard/member-portal-region-boundary';
import { MemberFocusLoading, MemberTurnRegion } from '@/components/dashboard/member-turn-region';
import { PortalCasesRegion } from '@/components/dashboard/member-portal-runtime';

import { getMemberPortalContext } from '../portal-context';

export default async function MemberCaseSlot({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>) {
  const { locale } = await params;
  const context = await getMemberPortalContext(locale);
  if (!context.ok) return null;
  return (
    <>
      <div className={styles.focus}>
        <Suspense fallback={<MemberFocusLoading label={context.memberTurnCopy.loading} />}>
          <MemberTurnRegion
            copy={context.memberTurnCopy}
            locale={context.locale}
            promise={context.memberTurnTask}
            retry={context.copy.membershipStatus.retry}
          />
        </Suspense>
        <Suspense fallback={<MemberFocusLoading />}>
          <MemberCaseFocus
            copy={context.copy}
            promise={context.caseTask}
            turnPromise={context.memberTurnTask}
          />
        </Suspense>
      </div>
      <div className={styles.cases} data-cases="">
        <Suspense
          fallback={<MemberPortalRegionBoundary copy={context.copy.regions.case} state="loading" />}
        >
          <PortalCasesRegion copy={context.copy} promise={context.caseTask} />
        </Suspense>
      </div>
    </>
  );
}
