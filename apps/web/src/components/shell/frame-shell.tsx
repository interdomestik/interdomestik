'use client';

import { usePathname } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { ClientShellUser } from './client-shell-user';
import type { FrameEntry, FrameMenu } from './frame-menu';
import { FrameMoreSheet } from './frame-more-sheet';
import { FrameHeaderAccount, FrameTopNavigation } from './frame-top-navigation';
import { MemberFrameBrand } from './member-frame-header';
import { RoleShell } from './role-shell';

/** Every entry of a menu once, the dock's first. */
function entriesOf(menu: FrameMenu): readonly FrameEntry[] {
  const all = [
    ...menu.main,
    ...menu.more.flatMap(group => group.entries),
    ...(menu.row ?? []),
    ...(menu.action ? [menu.action] : []),
  ];
  return all.filter((item, i) => all.findIndex(other => other.href === item.href) === i);
}

/** The one frame of every signed-in audience: header, computer's row, phone's dock and sheet. */
export function FrameShell({
  menu,
  user,
  context,
  tools,
  children,
}: Readonly<{
  menu: FrameMenu;
  user: ClientShellUser;
  /** Where the person is; read out, not shown. */
  context: ReactNode;
  /** Header controls before the account: search (office), bell. */
  tools?: ReactNode;
  children: ReactNode;
}>): ReactNode {
  const t = useTranslations('nav');
  const tBottom = useTranslations('dashboard.member_assistance.bottomNav');
  const tMenu = useTranslations('dashboard.member_assistance.moreSheet');
  const pathname = usePathname();
  const items = entriesOf(menu);
  const label = menu.label ?? tBottom('label');

  return (
    <RoleShell
      theme={menu.audience}
      density={menu.density}
      context={context}
      tools={tools}
      brand={<MemberFrameBrand href={menu.homeHref} audienceName={menu.name} />}
      items={items}
      primaryItems={menu.main}
      pathname={pathname}
      labels={{
        navigation: label,
        more: tBottom('more'),
        close: tMenu('close'),
        menu: t('menu'),
        toggleSidebar: t('toggleSidebar'),
      }}
      topNavigation={
        <FrameTopNavigation
          menu={menu}
          pathname={pathname}
          label={label}
          moreLabel={tBottom('more')}
        />
      }
      account={<FrameHeaderAccount user={user} menu={menu} pathname={pathname} />}
      moreSheet={<FrameMoreSheet menu={menu} items={items} pathname={pathname} user={user} />}
    >
      {children}
    </RoleShell>
  );
}
