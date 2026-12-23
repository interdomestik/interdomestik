'use client';

import { buildDashboardNavigationModel } from '@/hooks/use-dashboard-navigation';
import { usePathname } from '@/i18n/routing';
import { FileText, FolderOpen, House, LifeBuoy, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { ClientShellUser } from './client-shell-user';
import { MemberFrameBrand, MemberFrameLanguages } from './member-frame-header';
import { MemberMoreSheet } from './member-more-sheet';
import { MemberHeaderAccount, MemberTopNavigation } from './member-top-navigation';
import panels from './member-panels.module.css';
import { RoleShell } from './role-shell';
import { useDashboardShellSlots } from './dashboard-shell-slots';

const DIASPORA_LOCALE_QUERY_KEYS = ['country', 'origin', 'destination', 'transit'] as const;

/** Dock label and icon per destination, as on the member home's tiles; the routes stay the model's. */
const DOCK: Readonly<Record<string, readonly [label: string, icon: LucideIcon]>> = {
  '/member': ['home', House],
  '/member/claims': ['cases', FolderOpen],
  '/member/documents': ['documents', FileText],
  '/member/help': ['help', LifeBuoy],
};

export function MemberRoleShell({
  children,
  user,
}: Readonly<{ children: ReactNode; user: ClientShellUser }>): ReactNode {
  const t = useTranslations('nav');
  const tBottom = useTranslations('dashboard.member_assistance.bottomNav');
  const tMenu = useTranslations('dashboard.member_assistance.moreSheet');
  const pathname = usePathname();
  const slots = useDashboardShellSlots(user, false, panels.menu);
  const model = buildDashboardNavigationModel({ t, role: user.role, adminAccess: false });
  const memberItems = model.memberItems.map(item => {
    const dock = DOCK[item.href];
    return dock ? { ...item, shortTitle: tBottom(dock[0]), icon: dock[1] } : item;
  });
  const retainedLocaleQueryKeys =
    pathname === '/member/diaspora' ? DIASPORA_LOCALE_QUERY_KEYS : undefined;
  const primaryItems = memberItems
    .filter(item => item.mobileOrder !== undefined)
    .sort((a, b) => (a.mobileOrder ?? 0) - (b.mobileOrder ?? 0));
  const secondaryItems = memberItems.filter(item => !primaryItems.includes(item));

  return (
    <RoleShell
      {...slots}
      theme="member"
      brand={<MemberFrameBrand />}
      languages={<MemberFrameLanguages retainedLocaleQueryKeys={retainedLocaleQueryKeys} />}
      items={memberItems}
      primaryItems={primaryItems}
      pathname={pathname}
      labels={{
        navigation: tBottom('label'),
        more: tBottom('more'),
        close: tMenu('close'),
        menu: t('menu'),
        toggleSidebar: t('toggleSidebar'),
      }}
      topNavigation={
        <MemberTopNavigation
          items={[...primaryItems, ...secondaryItems]}
          pathname={pathname}
          label={tBottom('label')}
        />
      }
      account={
        <MemberHeaderAccount user={user} retainedLocaleQueryKeys={retainedLocaleQueryKeys}>
          {slots.account}
        </MemberHeaderAccount>
      }
      moreSheet={
        <MemberMoreSheet
          items={memberItems}
          secondaryItems={secondaryItems}
          pathname={pathname}
          user={user}
          retainedLocaleQueryKeys={retainedLocaleQueryKeys}
        />
      }
    >
      {/* Matches the previous member layout clip; per-page reflow follows separately. */}
      <div className="min-w-0 overflow-x-hidden">{children}</div>
    </RoleShell>
  );
}
