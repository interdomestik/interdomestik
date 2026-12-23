import { Suspense } from 'react';

import { Skeleton } from '@interdomestik/ui';

import { MemberCaseFocus } from '@/components/dashboard/member-case-focus';
import styles from '@/components/dashboard/member-home.module.css';
import { PortalMembershipRegion } from '@/components/dashboard/member-portal-membership';
import { MemberPortalRegionBoundary } from '@/components/dashboard/member-portal-region-boundary';
import { PortalCasesRegion } from '@/components/dashboard/member-portal-runtime';

import { getMemberPortalContext } from '../portal-context';

export default async function MemberCaseSlot({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>) {
  const { locale: requested } = await params;
  const context = await getMemberPortalContext(requested);
  if (!context.ok) return null;
  const { caseTask, copy, locale, membershipTask, memberTurnCopy, memberTurnTask } = context;
  return (
    <>
      <div className={styles.task}>
        <Suspense fallback={<MemberPortalRegionBoundary copy={memberTurnCopy} state="loading" />}>
          <MemberCaseFocus
            canDraft={context.canDraft}
            copy={copy}
            locale={locale}
            membershipPromise={membershipTask}
            promise={caseTask}
            turnCopy={memberTurnCopy}
            turnPromise={memberTurnTask}
          />
        </Suspense>
      </div>
      <div className={styles.card}>
        <Suspense
          fallback={
            <Skeleton aria-hidden="true" className={`rounded-sheet ${styles.placeholder}`} />
          }
        >
          <PortalMembershipRegion copy={copy} locale={locale} promise={membershipTask} />
        </Suspense>
      </div>
      <div className={styles.cases}>
        <Suspense
          fallback={<MemberPortalRegionBoundary copy={copy.regions.case} state="loading" />}
        >
          <PortalCasesRegion
            copy={copy}
            locale={locale}
            promise={caseTask}
            turnPromise={memberTurnTask}
          />
        </Suspense>
      </div>
    </>
  );
}
