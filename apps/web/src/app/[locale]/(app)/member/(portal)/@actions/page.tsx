import { Suspense } from 'react';

import { PortalActionsRegion } from '@/components/dashboard/member-portal-runtime';

import { getMemberPortalContext } from '../portal-context';

export default async function MemberActionsSlot({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>) {
  const { locale } = await params;
  const context = await getMemberPortalContext(locale);
  if (!context.ok) return null;
  return (
    <Suspense>
      <PortalActionsRegion
        canDraft={context.canDraft}
        copy={context.copy}
        locale={context.locale}
        membershipPromise={context.membershipTask}
        promise={context.caseTask}
        turnPromise={context.memberTurnTask}
      />
    </Suspense>
  );
}
