'use client';

import { resolvePortalHome, resolveUserNavLinks } from '@/components/dashboard/user-nav-links';
import { buildDashboardNavigationModel } from '@/hooks/use-dashboard-navigation';
import { usePathname } from '@/i18n/routing';
import { Building2, Euro, House, Inbox, Settings, UserRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import type { ClientShellUser } from './client-shell-user';
import { useDashboardShellSlots } from './dashboard-shell-slots';
import type { FrameEntry, FrameMenu } from './frame-menu';
import { FrameShell } from './frame-shell';
import { arrangeOfficeMenu, officeAccount } from './office-menu';
import styles from './role-workspace.module.css';

const HOME = '/agent';
const REQUESTS = '/agent/workspace';

function agentLocaleQueryKeys(pathname: string): readonly string[] {
  if (pathname.startsWith('/agent/members')) return ['q'];
  if (pathname.startsWith('/agent/clients')) return ['filter', 'search', 'from'];
  if (pathname === '/agent/leads' || pathname === `${REQUESTS}/leads`) {
    return ['status', 'cohort', 'selected', 'from'];
  }
  if (pathname.startsWith('/agent/leads/')) return ['from'];
  return [];
}

export function AgentRoleShell({
  children,
  user,
  agentTier,
}: Readonly<{ children: ReactNode; user: ClientShellUser; agentTier: string }>): ReactNode {
  const tNav = useTranslations('nav');
  const t = useTranslations('nav.office');
  const tDock = useTranslations('dashboard.member_assistance.bottomNav');
  const tShell = useTranslations('dashboard.shell.portal');
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const slots = useDashboardShellSlots(user, 'agent');
  // The one source of what the agent's tier opens: contacts and sponsors are not in every list.
  const { agentItems } = buildDashboardNavigationModel({
    t: tNav,
    role: user.role,
    agentTier,
    adminAccess: false,
  });
  // An agent grant opens this portal to other roles too: their settings and home stay their own.
  const { settingsHref } = resolveUserNavLinks(user.role, false);
  const admitted: FrameEntry[] = [
    ...agentItems.map(item => ({ ...item, exact: item.href === HOME })),
    { title: t('requests'), href: REQUESTS, icon: Inbox, exact: true },
    { title: tNav('settings'), href: settingsHref, icon: Settings },
  ].map(item => {
    if (pathname === `${REQUESTS}/leads` && item.href === '/agent/leads') {
      return { ...item, selected: true };
    }
    if (item.href !== pathname || !query) return item;
    return { ...item, href: `${item.href}?${query}` };
  });
  const entries = arrangeOfficeMenu(
    admitted,
    [
      { path: HOME, title: tDock('home'), icon: House },
      { path: REQUESTS },
      { path: '/agent/leads', title: t('contacts') },
      { path: '/agent/members', title: t('members'), icon: UserRound },
    ],
    [
      {
        places: [
          { path: '/agent/clients', icon: UserRound },
          { path: '/agent/commissions', icon: Euro },
          { path: '/agent/sponsors', icon: Building2 },
          { path: settingsHref },
        ],
      },
    ]
  );
  const menu: FrameMenu = {
    audience: 'agent',
    density: 'work',
    name: tShell('agent'),
    label: t('menu'),
    homeHref: resolvePortalHome(user.role),
    ...entries,
    retainedLocaleQueryKeys: agentLocaleQueryKeys(pathname),
    ...officeAccount(user.role, false, entries),
  };

  return (
    <FrameShell {...slots} menu={menu} user={user}>
      <div className={`${styles.page} space-y-6`}>{children}</div>
    </FrameShell>
  );
}
