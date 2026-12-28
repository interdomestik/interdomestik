import { Suspense } from 'react';

import { MemberCaseFocus } from '@/components/dashboard/member-case-focus';
import { MemberHomeSecondaryCase } from '@/components/dashboard/member-home-secondary-case';
import styles from '@/components/dashboard/member-home.module.css';
import { MemberPortalRegionBoundary } from '@/components/dashboard/member-portal-region-boundary';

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
      <div className={styles.secondarySlot}>
        <Suspense fallback={null}>
          <MemberHomeSecondaryCase copy={copy} promise={caseTask} turnPromise={memberTurnTask} />
        </Suspense>
      </div>
    </>
  );
}
