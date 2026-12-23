'use client';

import { SidebarUserMenu } from '@/components/dashboard/sidebar-user-menu';
import { Link } from '@/i18n/routing';
import { authClient } from '@/lib/auth-client';
import { signOutAndRedirectToLogin } from '@/lib/auth/logout';
import { SidebarFooter, useSidebar } from '@interdomestik/ui';
import { ArrowRight, LogOut, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, type ComponentProps, type ReactNode } from 'react';
import { MemberFrameLanguages } from './member-frame-header';
import styles from './member-more-sheet.module.css';
import panels from './member-panels.module.css';
import { MEMBER_FIRST_LOCALES } from './member-top-navigation';
import {
  getActiveShellNavigationItem,
  useClosePanelOnNavigate,
  type ShellNavigationItem,
} from './shell-navigation';

const NEW_CASE = '/member/claims/new';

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
    window.addEventListener('popstate', close);
    return () => {
      window.removeEventListener('popstate', close);
      watcher?.destroy();
    };
  }, [setOpenMobile]);
}

/** What the member's dock lacks: the person, a new case, the other destinations, language, sign-out. */
export function MemberMoreSheet({
  items,
  secondaryItems,
  pathname,
  user,
  retainedLocaleQueryKeys,
}: Readonly<{
  items: readonly ShellNavigationItem[];
  secondaryItems: readonly ShellNavigationItem[];
  pathname: string;
  user: NonNullable<ComponentProps<typeof SidebarUserMenu>['user']>;
  retainedLocaleQueryKeys?: readonly string[];
}>): ReactNode {
  const t = useTranslations('nav');
  const tMenu = useTranslations('dashboard.member_assistance.moreSheet');
  const locale = useLocale();
  const closePanel = useClosePanelOnNavigate();
  useCloseOnBack();

  const activeHref = getActiveShellNavigationItem(items, pathname)?.href;
  const link = (item: ShellNavigationItem) => ({
    href: item.href,
    prefetch: item.prefetch,
    'aria-current': activeHref === item.href ? ('page' as const) : undefined,
    onClick: closePanel,
  });
  const newCase = secondaryItems.find(item => item.href === NEW_CASE);
  const words: Readonly<Record<string, Readonly<{ title?: string; hint: string }>>> = {
    '/member/membership': { title: tMenu('membership'), hint: tMenu('membershipHint') },
    '/member/settings': { hint: tMenu('settingsHint') },
  };

  return (
    // The dialog's Tab loop moves the focus without scrolling; what takes it is brought into view.
    <div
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
          firstLocales={MEMBER_FIRST_LOCALES}
          menuClassName={panels.menu}
        />
      </SidebarFooter>
      <nav aria-label={t('menu')} className={styles.destinations}>
        {newCase && (
          <Link {...link(newCase)} className={styles.newCase}>
            <Plus aria-hidden="true" />
            <span>
              <strong>{tMenu('newCase')}</strong>
              <small>{tMenu('newCaseHint')}</small>
            </span>
            <ArrowRight aria-hidden="true" />
          </Link>
        )}
        {secondaryItems
          .filter(item => item !== newCase)
          .map(item => (
            <Link key={item.href} {...link(item)} className={styles.tile}>
              <item.icon aria-hidden="true" />
              <span>
                <strong>{words[item.href]?.title ?? item.title}</strong>
                {words[item.href] && <small>{words[item.href].hint}</small>}
              </span>
            </Link>
          ))}
      </nav>
      <div className={styles.sheetEnd}>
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
