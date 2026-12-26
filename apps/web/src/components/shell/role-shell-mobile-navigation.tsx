'use client';

import { Link } from '@/i18n/routing';
import {
  Button,
  Sheet,
  SheetClose,
  SheetContent,
  SheetTrigger,
  SidebarFooter,
  useSidebar,
} from '@interdomestik/ui';
import { Menu, MoreHorizontal, X } from 'lucide-react';
import { useLocale } from 'next-intl';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import type { FrameMenu } from './frame-menu';
import { forgetOpenSheet, sheetWaitsFor, takeOpenSheet } from './frame-sheet-language';
import styles from './frame-dock.module.css';
import sheet from './frame-more-sheet.module.css';
import {
  canRestoreMobileSheetFocus,
  recordMobileSheetOpener,
  type PendingSheetOpener,
} from './mobile-sheet-focus';
import { focusPageRegion, forgetPageFocus, sheetLeftForPage } from './page-focus';
import {
  getActiveShellNavigationItem,
  ShellNavigation,
  useClosePanelOnNavigate,
  type ShellNavigationItem,
} from './shell-navigation';

export type RoleShellLabels = Readonly<{
  navigation: string;
  more: string;
  close: string;
  menu?: string;
  toggleSidebar?: string;
}>;

/** Adds the theme's class; without a theme the class list stays exactly as it was. */
export const withTheme = (base: string, themed: string | undefined): string =>
  themed ? `${base} ${themed}` : base;

const DOCK_ENTRY =
  'flex min-h-14 min-w-11 flex-1 basis-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** The primary destinations and one button after them. */
function DockEntries({
  items,
  activeHref,
  children,
}: Readonly<{
  items: readonly ShellNavigationItem[];
  activeHref: string | undefined;
  children: ReactNode;
}>): ReactNode {
  const closePanel = useClosePanelOnNavigate();
  return (
    <div className="mx-auto flex max-w-lg items-stretch gap-1">
      {items.map(item => (
        <Link
          key={item.href}
          href={item.href}
          prefetch={item.prefetch}
          aria-current={activeHref === item.href ? 'page' : undefined}
          onClick={closePanel}
          className="flex min-h-14 min-w-11 flex-1 basis-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-center text-xs font-medium leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground"
        >
          <item.icon aria-hidden="true" className="size-5 shrink-0" />
          <span className="w-full break-words">{item.shortTitle ?? item.title}</span>
        </Link>
      ))}
      {children}
    </div>
  );
}

export function RoleShellMobileNavigation({
  items,
  primaryItems,
  pathname,
  labels,
  account,
  mode,
  panel = 'more',
  pendingOpener,
  page,
  onMoreOpen,
  theme,
  moreSheet,
}: Readonly<{
  items: readonly ShellNavigationItem[];
  primaryItems: readonly ShellNavigationItem[];
  pathname: string;
  labels: RoleShellLabels;
  account?: ReactNode;
  mode: 'bottom' | 'drawer';
  panel?: 'more' | 'sidebar';
  pendingOpener: RefObject<PendingSheetOpener | null>;
  /** The page's main region; it takes the focus when a link of the sheet leads on. */
  page?: RefObject<HTMLElement | null>;
  onMoreOpen?: () => void;
  theme?: FrameMenu['audience'];
  /** Replaces the list in the More sheet; the dock then stays in the sheet and closes it. */
  moreSheet?: ReactNode;
}>): ReactNode {
  const { openMobile, setOpenMobile, isMobile } = useSidebar();
  const returnFocus = useRef<HTMLElement | null>(null);
  const isDrawer = mode === 'drawer' || panel === 'sidebar';
  const primaryHrefs = new Set(primaryItems.map(item => item.href));
  const secondaryItems = items.filter(item => !primaryHrefs.has(item.href));
  const visibleItems = isDrawer ? items : secondaryItems;
  const active = getActiveShellNavigationItem(items, pathname);
  const moreActive = secondaryItems.some(item => item.href === active?.href);
  const title = isDrawer ? (labels.menu ?? labels.navigation) : labels.more;

  useEffect(() => {
    if (!isMobile) setOpenMobile(false);
  }, [isMobile, setOpenMobile]);

  const locale = useLocale();
  const moreButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isMobile && moreSheet && sheetWaitsFor(locale)) setOpenMobile(true);
  }, [isMobile, locale, moreSheet, setOpenMobile]);

  // However the sheet was closed (Escape, back, a link), it does not open again by itself.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (moreSheet && wasOpen.current && !openMobile) forgetOpenSheet();
    wasOpen.current = openMobile;
  }, [moreSheet, openMobile]);

  useEffect(() => {
    if (!isMobile || !openMobile) pendingOpener.current = null;
  }, [isMobile, openMobile, pendingOpener]);

  return (
    <Sheet open={isMobile && openMobile} onOpenChange={setOpenMobile}>
      {mode === 'drawer' ? (
        <SheetTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-11 md:hidden"
            data-sidebar="trigger"
            aria-label={labels.toggleSidebar ?? labels.navigation}
            onClick={event => {
              recordMobileSheetOpener(pendingOpener, event.currentTarget, isMobile && !openMobile);
            }}
          >
            <Menu aria-hidden="true" className="size-5" />
          </Button>
        </SheetTrigger>
      ) : (
        <nav
          aria-label={labels.navigation}
          data-testid="role-shell-bottom-nav"
          data-role-shell-bottom-navigation=""
          data-wp18-theme={theme}
          className={withTheme(
            'fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-1 backdrop-blur-xl md:hidden',
            theme && styles.dock
          )}
        >
          <DockEntries items={primaryItems} activeHref={active?.href}>
            <SheetTrigger asChild>
              <button
                ref={moreButton}
                type="button"
                onClick={event => {
                  recordMobileSheetOpener(
                    pendingOpener,
                    event.currentTarget,
                    isMobile && !openMobile
                  );
                  onMoreOpen?.();
                }}
                data-active={moreActive}
                // Of its entries only the open sheet could tell which page this is.
                aria-current={moreSheet && moreActive ? 'page' : undefined}
                className={`${DOCK_ENTRY} data-[active=true]:bg-primary data-[active=true]:text-primary-foreground`}
              >
                <MoreHorizontal aria-hidden="true" className="size-5 shrink-0" />
                <span className="w-full break-words">{labels.more}</span>
              </button>
            </SheetTrigger>
          </DockEntries>
        </nav>
      )}
      <SheetContent
        side={isDrawer ? 'left' : 'bottom'}
        data-sidebar="sidebar"
        data-mobile="true"
        data-wp18-theme={theme}
        titleText={title}
        descriptionText={labels.navigation}
        closeLabel={labels.close}
        onOpenAutoFocus={event => {
          forgetPageFocus();
          // Open again after a language change: the focus returns to the language, or for one that has
          // no button here to the account that lists it; later to "more".
          if (moreSheet && takeOpenSheet(locale)) {
            event.preventDefault();
            returnFocus.current = moreButton.current;
            const content = event.currentTarget as HTMLElement;
            const chosen =
              content.querySelector<HTMLElement>(`button[lang="${locale}"][aria-pressed="true"]`) ??
              content.querySelector<HTMLElement>('[data-testid="sidebar-user-menu-button"]');
            (chosen ?? content).focus();
            return;
          }
          const activeElement = document.activeElement;
          returnFocus.current =
            pendingOpener.current?.element ??
            (activeElement instanceof HTMLElement && activeElement !== document.body
              ? activeElement
              : null);
          pendingOpener.current = null;
        }}
        onCloseAutoFocus={event => {
          const target = returnFocus.current;
          returnFocus.current = null;
          pendingOpener.current = null;
          if (sheetLeftForPage() && page?.current) {
            event.preventDefault();
            focusPageRegion(page.current);
            return;
          }
          if (!canRestoreMobileSheetFocus(target)) return;
          target.focus();
          if (document.activeElement === target) event.preventDefault();
        }}
        className={
          moreSheet
            ? sheet.sheet
            : 'max-h-[85dvh] min-w-0 overflow-y-auto overscroll-contain pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-16 motion-reduce:animate-none motion-reduce:transition-none [&>button]:flex [&>button]:size-11 [&>button]:items-center [&>button]:justify-center'
        }
      >
        {moreSheet ? (
          <>
            {moreSheet}
            <nav
              aria-label={labels.navigation}
              data-wp18-theme={theme}
              className={`${styles.dock} ${styles.dockInSheet}`}
            >
              <DockEntries items={primaryItems} activeHref={active?.href}>
                <SheetClose asChild>
                  <button type="button" data-active="true" className={DOCK_ENTRY}>
                    <X aria-hidden="true" className="size-5 shrink-0" />
                    <span className="w-full break-words">{labels.close}</span>
                  </button>
                </SheetClose>
              </DockEntries>
            </nav>
          </>
        ) : (
          <div className="min-w-0 space-y-4">
            <p className="text-lg font-semibold">{title}</p>
            <ShellNavigation
              label={labels.menu ?? labels.navigation}
              pathname={pathname}
              groups={[{ id: 'workspace', items: visibleItems }]}
            />
            <SidebarFooter className="min-w-0 border-t pt-4 [&_button]:min-h-11 [&_button]:min-w-11">
              {account}
            </SidebarFooter>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
