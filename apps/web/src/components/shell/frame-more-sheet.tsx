'use client';

import { SidebarUserMenu } from '@/components/dashboard/sidebar-user-menu';
import { Link } from '@/i18n/routing';
import { authClient } from '@/lib/auth-client';
import { signOutAndRedirectToLogin } from '@/lib/auth/logout';
import { SidebarFooter, useSidebar } from '@interdomestik/ui';
import { ArrowRight, LogOut, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Fragment, useEffect, type ComponentProps, type ReactNode } from 'react';
import { MemberFrameLanguages } from './member-frame-header';
import end from './frame-more-sheet-end.module.css';
import styles from './frame-more-sheet.module.css';
import panels from './member-panels.module.css';
import type { FrameEntry, FrameMenu } from './frame-menu';
import { FIRST_LOCALES } from './frame-top-navigation';
import { askPageFocus } from './page-focus';
import { getActiveShellNavigationItem, useClosePanelOnNavigate } from './shell-navigation';

type CloseWatcherWindow = Window & {
  CloseWatcher?: new () => EventTarget & { destroy: () => void };
};

/**
 * The phone's back button closes the sheet, where the browser offers that (CloseWatcher).
 * Elsewhere back leaves the page, and the sheet never stays open over the next one.
 */
function useCloseOnBack(): void {
  const { setOpenMobile } = useSidebar();
  useEffect(() => {
    const close = () => setOpenMobile(false);
    const { CloseWatcher } = window as CloseWatcherWindow;
    const watcher = CloseWatcher ? new CloseWatcher() : null;
    watcher?.addEventListener('close', close);
    const leave = () => {
      askPageFocus();
      close();
    };
    window.addEventListener('popstate', leave);
    return () => {
      window.removeEventListener('popstate', leave);
      watcher?.destroy();
    };
  }, [setOpenMobile]);
}

/** What the dock lacks: the person, the one action, the other destinations, language, sign-out. */
export function FrameMoreSheet({
  menu,
  items,
  pathname,
  user,
}: Readonly<{
  menu: FrameMenu;
  /** Every entry of the menu, to mark the current one. */
  items: readonly FrameEntry[];
  pathname: string;
  user: NonNullable<ComponentProps<typeof SidebarUserMenu>['user']>;
}>): ReactNode {
  const t = useTranslations('nav');
  const locale = useLocale();
  const closePanel = useClosePanelOnNavigate();
  useCloseOnBack();

  const activeHref = getActiveShellNavigationItem(items, pathname)?.href;
  const link = (item: FrameEntry) => ({
    href: item.href,
    prefetch: item.prefetch,
    'aria-current': activeHref === item.href ? ('page' as const) : undefined,
    onClick: closePanel,
  });
  const { action, retainedLocaleQueryKeys } = menu;
  // Few entries are large tiles; many are compact ones under their group's name.
  const many = !action || menu.more.flatMap(group => group.entries).length > 2;

  return (
    // The dialog's Tab loop moves the focus without scrolling; what takes it is brought into view.
    <div
      data-frame-sheet=""
      className={styles.sheetBody}
      onFocus={({ currentTarget, target }) => {
        // The account menu lies outside this element; its own scrolling is enough.
        if (currentTarget.contains(target)) target.scrollIntoView?.({ block: 'nearest' });
      }}
    >
      <SidebarFooter className={styles.person}>
        <SidebarUserMenu
          user={user}
          retainedLocaleQueryKeys={retainedLocaleQueryKeys}
          firstLocales={FIRST_LOCALES}
          menuClassName={panels.menu}
          theme={menu.audience}
          line={menu.person?.line}
          profileHref={menu.profileHref}
          settingsHref={
            items.some(item => item.href === menu.settingsHref) ? undefined : menu.settingsHref
          }
          adminHref={menu.adminHref}
          agentHref={menu.agentHref}
          onNavigate={closePanel}
        />
      </SidebarFooter>
      <nav
        aria-label={t('menu')}
        className={many ? `${styles.destinations} ${styles.many}` : styles.destinations}
      >
        {action && (
          <Link {...link(action)} className={styles.newCase}>
            <Plus aria-hidden="true" />
            <span>
              <strong>{action.title}</strong>
              {action.hint && <small>{action.hint}</small>}
            </span>
            <ArrowRight aria-hidden="true" />
          </Link>
        )}
        {menu.more.map(group => (
          <Fragment key={group.label ?? group.entries[0]?.href}>
            {group.label && <p className={styles.group}>{group.label}</p>}
            {group.entries.map(item => (
              <Link key={item.href} {...link(item)} className={styles.tile} data-tone={item.tone}>
                <item.icon aria-hidden="true" />
                <span>
                  <strong>{item.title}</strong>
                  {item.hint && !many && <small>{item.hint}</small>}
                </span>
              </Link>
            ))}
          </Fragment>
        ))}
      </nav>
      <div className={end.sheetEnd}>
        <MemberFrameLanguages retainedLocaleQueryKeys={retainedLocaleQueryKeys} />
        <button
          type="button"
          onClick={() => void signOutAndRedirectToLogin({ locale, signOut: authClient.signOut })}
        >
          <LogOut aria-hidden="true" />
          {t('logout')}
        </button>
      </div>
    </div>
  );
}
