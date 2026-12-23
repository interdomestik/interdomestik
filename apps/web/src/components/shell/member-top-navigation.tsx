'use client';

import { SidebarUserMenu } from '@/components/dashboard/sidebar-user-menu';
import { Link } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { ClientShellUser } from './client-shell-user';
import panels from './member-panels.module.css';
import styles from './member-top-navigation.module.css';
import { getActiveShellNavigationItem, type ShellNavigationItem } from './shell-navigation';

const PLACES = [
  '/member',
  '/member/claims',
  '/member/documents',
  '/member/membership',
  '/member/help',
];
/** Listed first wherever the member chooses a language. */
export const MEMBER_FIRST_LOCALES = ['sq', 'mk'] as const;

/** The computer's destinations, from 900 px; below that the dock and its sheet lead. */
export function MemberTopNavigation({
  items,
  pathname,
  label,
}: Readonly<{
  items: readonly ShellNavigationItem[];
  pathname: string;
  label: string;
}>): ReactNode {
  const tMenu = useTranslations('dashboard.member_assistance.moreSheet');
  const places = PLACES.flatMap(href => items.find(item => item.href === href) ?? []);
  // A new case belongs to Cases here: the row has no entry of its own for it.
  const active = getActiveShellNavigationItem(places, pathname);

  return (
    <nav aria-label={label} data-testid="member-top-navigation" className={styles.places}>
      {places.map(item => (
        <Link
          key={item.href}
          href={item.href}
          prefetch={item.prefetch}
          aria-current={active === item ? 'page' : undefined}
        >
          {item.href === '/member/membership'
            ? tMenu('membership')
            : (item.shortTitle ?? item.title)}
        </Link>
      ))}
    </nav>
  );
}

/** The phone keeps its account menu; the computer's also holds settings and all languages. */
export function MemberHeaderAccount({
  user,
  retainedLocaleQueryKeys,
  children,
}: Readonly<{
  user: ClientShellUser;
  retainedLocaleQueryKeys?: readonly string[];
  children: ReactNode;
}>): ReactNode {
  return (
    <>
      <div className={styles.onPhone}>{children}</div>
      <div className={styles.onComputer}>
        <SidebarUserMenu
          user={user}
          retainedLocaleQueryKeys={retainedLocaleQueryKeys}
          settingsHref="/member/settings"
          firstLocales={MEMBER_FIRST_LOCALES}
          menuClassName={panels.menu}
        />
      </div>
    </>
  );
}
