'use client';

import { buildDashboardNavigationModel } from '@/hooks/use-dashboard-navigation';
import { usePathname } from '@/i18n/routing';
import { FileText, FolderOpen, House, LifeBuoy, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { ClientShellUser } from './client-shell-user';
import { NotificationBell } from '@/components/notifications';
import { useDashboardShellSlots } from './dashboard-shell-slots';
import type { FrameEntry, FrameMenu } from './frame-menu';
import { FrameShell } from './frame-shell';

const NEW_CASE = '/member/claims/new';
const SETTINGS = '/member/settings';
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
  const { context } = useDashboardShellSlots(user);
  const model = buildDashboardNavigationModel({ t, role: user.role, adminAccess: false });
  const at = (href: string): FrameEntry => {
    const item = model.memberItems.find(entry => entry.href === href)!;
    const dock = DOCK[href];
    return dock ? { ...item, shortTitle: tBottom(dock[0]), icon: dock[1] } : item;
  };
  const membership: FrameEntry = {
    ...at('/member/membership'),
    title: tMenu('membership'),
    shortTitle: tMenu('membership'),
    hint: tMenu('membershipHint'),
    tone: 'success',
  };
  const main = model.memberItems
    .filter(item => item.mobileOrder !== undefined)
    .sort((a, b) => (a.mobileOrder ?? 0) - (b.mobileOrder ?? 0))
    .map(item => at(item.href));
  const menu: FrameMenu = {
    audience: 'member',
    density: 'calm',
    homeHref: '/member',
    main,
    row: [
      at('/member'),
      at('/member/claims'),
      at('/member/documents'),
      membership,
      at('/member/help'),
    ],
    action: { ...at(NEW_CASE), title: tMenu('newCase'), hint: tMenu('newCaseHint') },
    more: [{ entries: [membership, { ...at(SETTINGS), hint: tMenu('settingsHint') }] }],
    settingsHref: SETTINGS,
    retainedLocaleQueryKeys:
      pathname === '/member/diaspora' ? DIASPORA_LOCALE_QUERY_KEYS : undefined,
  };

  return (
    <FrameShell
      menu={menu}
      user={user}
      context={context}
      // Calm density has no search here.
      tools={<NotificationBell subscriberId={user.id} prefetchNotifications={false} />}
    >
      {/* Matches the previous member layout clip; per-page reflow follows separately. */}
      <div className="min-w-0 overflow-x-hidden">{children}</div>
    </FrameShell>
  );
}
