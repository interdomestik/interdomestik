'use client';

import { Link } from '@/i18n/routing';
import {
  Button,
  Sheet,
  SheetContent,
  SheetTrigger,
  SidebarFooter,
  useSidebar,
} from '@interdomestik/ui';
import { Menu, MoreHorizontal } from 'lucide-react';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import {
  canRestoreMobileSheetFocus,
  recordMobileSheetOpener,
  type PendingSheetOpener,
} from './mobile-sheet-focus';
import styles from './role-shell.module.css';
import {
  getActiveShellNavigationItem,
  ShellNavigation,
  type ShellNavigationItem,
} from './shell-navigation';

export type RoleShellLabels = Readonly<{
  navigation: string;
  more: string;
  close: string;
  menu?: string;
  toggleSidebar?: string;
}>;

const TAB_CLASS =
  'relative flex min-h-14 min-w-11 flex-1 basis-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-center text-xs font-medium leading-tight text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-muted-300';

export function RoleShellMobileNavigation({
  items,
  primaryItems,
  pathname,
  labels,
  account,
  mode,
  panel = 'more',
  pendingOpener,
  onMoreOpen,
}: Readonly<{
  items: readonly ShellNavigationItem[];
  primaryItems: readonly ShellNavigationItem[];
  pathname: string;
  labels: RoleShellLabels;
  account: ReactNode;
  mode: 'bottom' | 'drawer';
  panel?: 'more' | 'sidebar';
  pendingOpener: RefObject<PendingSheetOpener | null>;
  onMoreOpen?: () => void;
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
            className="size-11 shrink-0 [@media(any-pointer:coarse)]:size-12 md:hidden"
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
          className="fixed inset-x-0 bottom-0 z-40 border-t bg-card pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-1 md:hidden"
        >
          <div className="mx-auto flex max-w-lg items-stretch gap-1">
            {primaryItems.map(item => (
              <Link
                key={item.href}
                href={item.href}
                prefetch={item.prefetch}
                aria-current={active?.href === item.href ? 'page' : undefined}
                className={TAB_CLASS}
              >
                <item.icon aria-hidden="true" className="size-6 shrink-0" strokeWidth={1.75} />
                <span className="w-full break-words">{item.shortTitle ?? item.title}</span>
              </Link>
            ))}
            <SheetTrigger asChild>
              <button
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
                className={TAB_CLASS}
              >
                <MoreHorizontal aria-hidden="true" className="size-6 shrink-0" strokeWidth={1.75} />
                <span className="w-full break-words">{labels.more}</span>
              </button>
            </SheetTrigger>
          </div>
        </nav>
      )}
      <SheetContent
        side={isDrawer ? 'left' : 'bottom'}
        data-sidebar="sidebar"
        data-mobile="true"
        titleText={title}
        descriptionText={labels.navigation}
        closeLabel={labels.close}
        onOpenAutoFocus={() => {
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
          if (!canRestoreMobileSheetFocus(target)) return;
          target.focus();
          if (document.activeElement === target) event.preventDefault();
        }}
        className={`${styles.shell} max-h-[85dvh] min-w-0 overflow-y-auto overscroll-contain bg-sidebar pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-16 text-sidebar-foreground motion-reduce:animate-none motion-reduce:transition-none [&>button]:flex [&>button]:size-11 [&>button]:items-center [&>button]:justify-center [@media(any-pointer:coarse)]:[&>button]:size-12`}
      >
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
      </SheetContent>
    </Sheet>
  );
}
