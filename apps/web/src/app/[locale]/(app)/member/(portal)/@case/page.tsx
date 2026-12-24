import { Suspense } from 'react';

import { Skeleton } from '@interdomestik/ui';

import { MemberCaseFocus } from '@/components/dashboard/member-case-focus';
import styles from '@/components/dashboard/member-home.module.css';
import { PortalMembershipRegion } from '@/components/dashboard/member-portal-membership';
import { MemberPortalRegionBoundary } from '@/components/dashboard/member-portal-region-boundary';
import { PortalCasesRegion } from '@/components/dashboard/member-portal-runtime';

import { getMemberPortalContext } from '../portal-context';

const REQUESTS_UNREAD = Promise.resolve({ ok: true, request: null } as const);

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
          {/* The cases do not wait for the requests, which add whose turn it is. */}
          <Suspense
            fallback={
              <PortalCasesRegion
                copy={copy}
                locale={locale}
                promise={caseTask}
                turnPromise={REQUESTS_UNREAD}
              />
            }
          >
            <PortalCasesRegion
              copy={copy}
              locale={locale}
              promise={caseTask}
              turnPromise={memberTurnTask}
            />
          </Suspense>
        </Suspense>
      </div>
    </>
  );
}
