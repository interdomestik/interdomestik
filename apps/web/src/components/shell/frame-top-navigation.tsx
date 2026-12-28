'use client';

import { SidebarUserMenu } from '@/components/dashboard/sidebar-user-menu';
import { Link } from '@/i18n/routing';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@interdomestik/ui';
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ClientShellUser } from './client-shell-user';
import type { FrameMenu } from './frame-menu';
import styles from './frame-top-navigation.module.css';
import panels from './member-panels.module.css';
import { getActiveShellNavigationItem } from './shell-navigation';

/** Listed first wherever a person chooses a language. */
export const FIRST_LOCALES = ['sq', 'mk'] as const;

/**
 * The computer's destinations, from 900 px; below that the dock and its sheet lead. What the sheet
 * holds and neither the row nor the account menu lists stands under "more".
 */
export function FrameTopNavigation({
  menu,
  pathname,
  label,
  moreLabel,
}: Readonly<{
  menu: FrameMenu;
  pathname: string;
  label: string;
  moreLabel: string;
}>): ReactNode {
  const places = menu.row ?? menu.main;
  const listed = new Set([...places.map(item => item.href), menu.settingsHref]);
  const beyond = menu.more.flatMap(group => group.entries).some(item => !listed.has(item.href));
  const groups = beyond
    ? menu.more.map(group => ({
        ...group,
        entries: group.entries.filter(item => !places.some(place => place.href === item.href)),
      }))
    : [];
  // A page below an entry, such as a new case below Cases, keeps that entry marked.
  const active = getActiveShellNavigationItem(
    [...places, ...groups.flatMap(group => group.entries)],
    pathname
  );
  const current = (href: string) => (active?.href === href ? ('page' as const) : undefined);

  return (
    <nav
      aria-label={label}
      data-testid={`${menu.audience}-top-navigation`}
      className={styles.places}
    >
      {places.map(item => (
        <Link
          key={item.href}
          href={item.href}
          prefetch={item.prefetch}
          aria-current={current(item.href)}
        >
          {item.shortTitle ?? item.title}
        </Link>
      ))}
      {beyond && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-current={active && !places.includes(active) ? 'page' : undefined}
            >
              {moreLabel}
              <ChevronDown aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            data-wp18-theme={menu.audience}
            className={`${panels.menu} ${styles.list} w-72 [&_[role=menuitem]]:min-h-11`}
          >
            {groups.map(group => (
              <DropdownMenuGroup key={group.label ?? group.entries[0]?.href}>
                {group.label && (
                  <DropdownMenuLabel className={styles.label}>{group.label}</DropdownMenuLabel>
                )}
                {group.entries.map(item => (
                  <DropdownMenuItem key={item.href} asChild>
                    <Link
                      href={item.href}
                      prefetch={item.prefetch}
                      aria-current={current(item.href)}
                    >
                      <item.icon aria-hidden="true" className="mr-2 size-4" />
                      {item.title}
                    </Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </nav>
  );
}

/** The computer's account menu: the one action, settings and all languages; the phone has its sheet. */
export function FrameHeaderAccount({
  user,
  menu,
  pathname,
}: Readonly<{ user: ClientShellUser; menu: FrameMenu; pathname: string }>): ReactNode {
  return (
    <div className={styles.onComputer}>
      <SidebarUserMenu
        user={user}
        retainedLocaleQueryKeys={menu.retainedLocaleQueryKeys}
        profileHref={menu.profileHref}
        settingsHref={menu.settingsHref}
        adminHref={menu.adminHref}
        agentHref={menu.agentHref}
        action={menu.action}
        currentPath={pathname}
        firstLocales={FIRST_LOCALES}
        // The office's menus float alike; the member's keeps its approved look.
        menuClassName={menu.audience === 'member' ? panels.menu : `${panels.menu} ${styles.list}`}
        theme={menu.audience}
      />
    </div>
  );
}
