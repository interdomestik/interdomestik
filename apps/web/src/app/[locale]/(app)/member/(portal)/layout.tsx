import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import type { ReactNode } from 'react';

import { MemberPortalFrame } from '@/components/dashboard/member-portal-frame';

import { getMemberPortalContext } from './portal-context';
import MemberPortalPage from './page';

type Props = Readonly<{
  actions: ReactNode;
  case: ReactNode;
  children: ReactNode;
  params: Promise<{ locale: string }>;
}>;

export default async function MemberPortalLayout({ actions, case: caseRegion, params }: Props) {
  const { locale } = await params;
  const context = await getMemberPortalContext(locale);
  if (!context.ok) return <MemberAcceptanceStep locale={locale} refusal={context} />;
  return (
    <MemberPortalPage
      content={
        <div data-testid="member-dashboard-ready">
          <MemberPortalFrame copy={context.copy} actionsRegion={actions} caseRegion={caseRegion} />
        </div>
      }
    />
  );
}
