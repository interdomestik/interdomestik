'use client';

import { buildDashboardNavigationModel } from '@/hooks/use-dashboard-navigation';
import { usePathname } from '@/i18n/routing';
import { FileText, FolderOpen, House, LifeBuoy, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';
import type { MembershipTone } from '@/components/dashboard/membership-tone';
import type { ClientShellUser } from './client-shell-user';
import { NotificationBell } from '@/components/notifications';
import { useDashboardShellSlots } from './dashboard-shell-slots';
import type { FrameEntry, FrameMenu } from './frame-menu';
import { FrameShell } from './frame-shell';

const NEW_CASE = '/member/claims/new';
const SETTINGS = '/member/settings';
const CASES = '/member/claims';
const DOCUMENTS = '/member/documents';
const MEMBERSHIP = '/member/membership';
const UPLOAD_PATH = /^\/member\/claims\/[^/]+\/upload(?:\/|$)/;
const DIASPORA_LOCALE_QUERY_KEYS = ['country', 'origin', 'destination', 'transit'] as const;

/** Dock label and icon per destination, as on the member home's tiles; the routes stay the model's. */
const DOCK: Readonly<Record<string, readonly [label: string, icon: LucideIcon]>> = {
  '/member': ['home', House],
  '/member/claims': ['cases', FolderOpen],
  '/member/documents': ['documents', FileText],
  '/member/help': ['help', LifeBuoy],
};

function localeQueryKeys(pathname: string) {
  if (pathname === '/member/diaspora') return DIASPORA_LOCALE_QUERY_KEYS;
  if (pathname === CASES) return ['status', 'search', 'page'];
  if (pathname === MEMBERSHIP) return ['selected'];
  const uploadPrefix = pathname.match(UPLOAD_PATH)?.[0];
  if (!uploadPrefix) return undefined;
  return uploadPrefix === pathname ? ['request', 'step'] : ['request'];
}

/** White until the membership is read, and when it could not be: nothing is promised meanwhile. */
function useMembershipTone(task: Promise<MembershipTone> | undefined): MembershipTone {
  const [read, setRead] = useState<{ task: typeof task; tone: MembershipTone }>();
  useEffect(() => {
    let current = true;
    task?.then(
      tone => current && setRead({ task, tone }),
      () => current && setRead({ task, tone: 'inactive' })
    );
    return () => {
      current = false;
    };
  }, [task]);
  // An earlier answer does not stand for a read that is still open.
  return read && read.task === task ? read.tone : 'inactive';
}

export function MemberRoleShell({
  children,
  user,
  membership: membershipTask,
}: Readonly<{
  children: ReactNode;
  user: ClientShellUser;
  /** Read by the layout, which does not wait for it. */
  membership?: Promise<MembershipTone>;
}>): ReactNode {
  const tone = useMembershipTone(membershipTask);
  const t = useTranslations('nav');
  const tBottom = useTranslations('dashboard.member_assistance.bottomNav');
  const tMenu = useTranslations('dashboard.member_assistance.moreSheet');
  const pathname = usePathname();
  const { context } = useDashboardShellSlots(user);
  const model = buildDashboardNavigationModel({ t, role: user.role, adminAccess: false });
  const at = (href: string): FrameEntry => {
    const item = model.memberItems.find(entry => entry.href === href)!;
    const dock = DOCK[href];
    const active =
      UPLOAD_PATH.test(pathname) && (href === CASES || href === DOCUMENTS)
        ? { selected: href === DOCUMENTS }
        : {};
    return dock ? { ...item, ...active, shortTitle: tBottom(dock[0]), icon: dock[1] } : item;
  };
  const membership: FrameEntry = {
    ...at('/member/membership'),
    title: tMenu('membership'),
    shortTitle: tMenu('membership'),
    hint: tMenu('membershipHint'),
    tone,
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
    retainedLocaleQueryKeys: localeQueryKeys(pathname),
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
