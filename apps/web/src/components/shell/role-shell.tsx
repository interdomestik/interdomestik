'use client';

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@interdomestik/ui';
import { useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { recordMobileSheetOpener, type PendingSheetOpener } from './mobile-sheet-focus';
import { RoleShellMobileNavigation, type RoleShellLabels } from './role-shell-mobile-navigation';
import styles from './role-shell.module.css';
import {
  getActiveShellNavigationItem,
  ShellNavigation,
  type ShellNavigationItem,
} from './shell-navigation';

type RoleShellProps = Readonly<{
  children: ReactNode;
  items: readonly ShellNavigationItem[];
  primaryItems?: readonly ShellNavigationItem[];
  pathname: string;
  labels: RoleShellLabels;
  brand: ReactNode;
  context?: ReactNode;
  tools?: ReactNode;
  account: ReactNode;
  sidebarAccount: ReactNode;
  mobileNavigation?: 'bottom' | 'drawer';
  /** Portal marker for the desktop sidebar; existing portal and security specs locate it by test id. */
  sidebarTestId?: string;
}>;

function RoleShellHeaderTrigger({
  mode,
  labels,
  pendingOpener,
  onOpen,
}: Readonly<{
  mode: 'bottom' | 'drawer';
  labels: RoleShellLabels;
  pendingOpener: RefObject<PendingSheetOpener | null>;
  onOpen: () => void;
}>): ReactNode {
  const { isMobile, openMobile } = useSidebar();
  return (
    <SidebarTrigger
      className={`size-11 shrink-0 [@media(any-pointer:coarse)]:size-12${mode === 'drawer' ? ' hidden md:inline-flex' : ''}`}
      title={labels.toggleSidebar ?? labels.navigation}
      aria-label={labels.toggleSidebar ?? labels.navigation}
      onClick={event => {
        const opening = isMobile && !openMobile;
        recordMobileSheetOpener(pendingOpener, event.currentTarget, opening);
        if (opening) onOpen();
      }}
    />
  );
}

function RoleShellDesktopSidebar({
  items,
  pathname,
  labels,
  brand,
  sidebarAccount,
  sidebarTestId = 'role-shell-sidebar',
}: RoleShellProps): ReactNode {
  const { isMobile } = useSidebar();
  if (isMobile) return null;

  return (
    <Sidebar collapsible="icon" className="shrink-0">
      <div data-testid={sidebarTestId} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {brand}
        <SidebarContent className="min-w-0 px-2 py-3 group-data-[state=collapsed]:px-0">
          <ShellNavigation
            label={labels.menu ?? labels.navigation}
            pathname={pathname}
            groups={[{ id: 'workspace', items }]}
          />
        </SidebarContent>
        <SidebarFooter className="min-w-0 border-t group-data-[state=collapsed]:items-center [&_button]:min-h-11 [&_button]:min-w-11">
          {sidebarAccount}
        </SidebarFooter>
      </div>
    </Sidebar>
  );
}

/** Presentation only: callers supply admitted destinations, context and account controls. */
export function RoleShell(props: RoleShellProps): ReactNode {
  const { children, context, tools, account, mobileNavigation = 'bottom', labels } = props;
  const activeItem = getActiveShellNavigationItem(props.items, props.pathname);
  const isDrawer = mobileNavigation === 'drawer';
  const [mobilePanel, setMobilePanel] = useState<'more' | 'sidebar'>('more');
  const pendingOpener = useRef<PendingSheetOpener | null>(null);
  const mobileNavigationControl = (
    <RoleShellMobileNavigation
      items={props.items}
      primaryItems={props.primaryItems ?? []}
      pathname={props.pathname}
      labels={labels}
      account={props.sidebarAccount}
      mode={mobileNavigation}
      panel={mobilePanel}
      pendingOpener={pendingOpener}
      onMoreOpen={() => setMobilePanel('more')}
    />
  );

  return (
    <SidebarProvider
      defaultOpen
      className={`min-w-0 ${styles.shell}`}
      data-testid="role-shell"
      style={{ '--sidebar-width-icon': '4rem' } as CSSProperties}
    >
      <RoleShellDesktopSidebar {...props} />
      <div className="flex min-h-svh min-w-0 flex-1 flex-col bg-background text-foreground">
        <header
          data-role-shell-header=""
          className="sticky top-0 z-30 flex min-h-14 min-w-0 items-center gap-2 border-b bg-card pb-1 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(0.25rem,env(safe-area-inset-top))]"
        >
          <RoleShellHeaderTrigger
            mode={mobileNavigation}
            labels={labels}
            pendingOpener={pendingOpener}
            onOpen={() => setMobilePanel('sidebar')}
          />
          {isDrawer && mobileNavigationControl}
          <div
            data-testid="portal-surface-indicator"
            className={`min-w-0 flex-1 text-sm font-medium text-muted-foreground [overflow-wrap:anywhere] dark:text-muted-300${isDrawer ? '' : ' sr-only md:not-sr-only'}`}
          >
            {context ?? activeItem?.shortTitle ?? activeItem?.title ?? labels.navigation}
          </div>
          <div
            className={`flex min-w-0 items-center justify-end gap-2 [&_button]:min-h-11 [&_button]:min-w-11 ${isDrawer ? 'max-w-[65%]' : 'flex-1 md:flex-none'}`}
          >
            {tools}
            {account}
          </div>
        </header>
        <main
          className={
            mobileNavigation === 'bottom'
              ? 'min-w-0 flex-1 pb-[calc(7rem+env(safe-area-inset-bottom))] md:p-8 md:pt-6'
              : 'min-w-0 flex-1 md:p-8 md:pt-6'
          }
        >
          {children}
        </main>
      </div>
      {mobileNavigation === 'bottom' && mobileNavigationControl}
    </SidebarProvider>
  );
}
