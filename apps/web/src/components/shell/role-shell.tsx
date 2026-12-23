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
import styles from './member-frame.module.css';
import panels from './member-panels.module.css';
import { recordMobileSheetOpener, type PendingSheetOpener } from './mobile-sheet-focus';
import {
  RoleShellMobileNavigation,
  withTheme,
  type RoleShellLabels,
} from './role-shell-mobile-navigation';
import { ShellNavigation, type ShellNavigationItem } from './shell-navigation';

type RoleShellProps = Readonly<{
  children: ReactNode;
  items: readonly ShellNavigationItem[];
  primaryItems?: readonly ShellNavigationItem[];
  pathname: string;
  labels: RoleShellLabels;
  brand: ReactNode;
  context: ReactNode;
  tools?: ReactNode;
  account: ReactNode;
  sidebarAccount: ReactNode;
  mobileNavigation?: 'bottom' | 'drawer';
  /** Portal marker for the desktop sidebar; existing portal and security specs locate it by test id. */
  sidebarTestId?: string;
  /** The scoped WP-18 look, with the brand in the header. Without it the frame stays as it was. */
  theme?: 'member';
  /** Language choice beside the brand; shown only with a theme. */
  languages?: ReactNode;
  /** The phone's More sheet. With it there is no side drawer: the header button is for the sidebar. */
  moreSheet?: ReactNode;
}>;

const ICON_WIDTH = { '--sidebar-width-icon': '4rem' } as CSSProperties;
/** Wider by the safe area, so a phone held sideways never cuts the sidebar; with enlarged text it
    leaves more than half of the screen to the page. */
const THEMED_WIDTHS = {
  '--sidebar-width': 'calc(min(16rem, 45vw) + env(safe-area-inset-left))',
  '--sidebar-width-icon': 'calc(4rem + env(safe-area-inset-left))',
} as CSSProperties;

function RoleShellHeaderTrigger({
  onPhone,
  labels,
  pendingOpener,
  onOpen,
}: Readonly<{
  onPhone: boolean;
  labels: RoleShellLabels;
  pendingOpener: RefObject<PendingSheetOpener | null>;
  onOpen: () => void;
}>): ReactNode {
  const { isMobile, openMobile } = useSidebar();
  return (
    <SidebarTrigger
      className={onPhone ? 'size-11 shrink-0' : 'hidden size-11 shrink-0 md:inline-flex'}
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
  theme,
}: RoleShellProps): ReactNode {
  const { isMobile } = useSidebar();
  if (isMobile) return null;

  return (
    <Sidebar collapsible="icon" className="shrink-0 border-r">
      <div
        data-testid={sidebarTestId}
        data-wp18-theme={theme}
        className={withTheme('flex min-h-0 min-w-0 flex-1 flex-col', theme && panels.sidebar)}
      >
        {theme ? (
          <div className={panels.corner} />
        ) : (
          <div className="[&_a]:min-h-11 group-data-[state=collapsed]:[&_[data-sidebar=header]]:m-0 group-data-[state=collapsed]:[&_[data-sidebar=header]]:p-0">
            {brand}
          </div>
        )}
        <SidebarContent className="min-w-0 px-2 py-3 group-data-[state=collapsed]:px-0 [&_a]:min-w-11">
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
  const { children, context, tools, account, mobileNavigation = 'bottom', labels, theme } = props;
  const { moreSheet } = props;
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
      theme={theme}
      moreSheet={moreSheet}
    />
  );

  return (
    <SidebarProvider
      defaultOpen={false}
      className="min-w-0"
      data-testid="role-shell"
      style={theme ? THEMED_WIDTHS : ICON_WIDTH}
    >
      <RoleShellDesktopSidebar {...props} />
      <div
        className={withTheme('bg-mesh flex min-h-svh min-w-0 flex-1 flex-col', theme && 'relative')}
      >
        {theme && <div aria-hidden="true" data-wp18-theme={theme} className={styles.ground} />}
        <header
          data-role-shell-header=""
          data-wp18-theme={theme}
          className={withTheme(
            'sticky top-0 z-30 flex min-h-16 min-w-0 flex-wrap items-center gap-2 border-b bg-background/95 py-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] backdrop-blur-xl',
            theme && styles.header
          )}
        >
          <RoleShellHeaderTrigger
            onPhone={mobileNavigation === 'bottom' && !moreSheet}
            labels={labels}
            pendingOpener={pendingOpener}
            onOpen={() => setMobilePanel('sidebar')}
          />
          {mobileNavigation === 'drawer' && mobileNavigationControl}
          {theme && props.brand}
          <div
            className={withTheme(
              'min-w-0 flex-1 break-words',
              theme && `max-md:sr-only ${styles.context}`
            )}
          >
            {context}
          </div>
          {theme && props.languages}
          <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-2 md:w-auto [&_button]:min-h-11 [&_button]:min-w-11">
            {tools}
            {account}
          </div>
        </header>
        <main
          className={withTheme(
            mobileNavigation === 'bottom'
              ? 'min-w-0 flex-1 pb-[calc(7rem+env(safe-area-inset-bottom))] md:p-8 md:pt-6'
              : 'min-w-0 flex-1 md:p-8 md:pt-6',
            theme && styles.main
          )}
        >
          {children}
        </main>
      </div>
      {mobileNavigation === 'bottom' && mobileNavigationControl}
    </SidebarProvider>
  );
}
