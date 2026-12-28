'use client';

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@interdomestik/ui';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import type { FrameMenu } from './frame-menu';
import styles from './member-frame.module.css';
import { recordMobileSheetOpener, type PendingSheetOpener } from './mobile-sheet-focus';
import {
  RoleShellMobileNavigation,
  withTheme,
  type RoleShellLabels,
} from './role-shell-mobile-navigation';
import { focusPageRegion, pageTakesFocus } from './page-focus';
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
  /** The account control of the sidebar and the phone's list; not used with `topNavigation`. */
  sidebarAccount?: ReactNode;
  mobileNavigation?: 'bottom' | 'drawer';
  /** Portal marker for the desktop sidebar; existing portal and security specs locate it by test id. */
  sidebarTestId?: string;
  /** The scoped WP-18 look, with the brand in the header. Without it the frame stays as it was. */
  theme?: FrameMenu['audience'];
  /** The office's denser sizes, for pages that take the theme. */
  density?: FrameMenu['density'];
  /** The phone's More sheet instead of the list and the side drawer. */
  moreSheet?: ReactNode;
  /** The computer's destinations in the header; there is then no sidebar and no button for it. */
  topNavigation?: ReactNode;
}>;

const ICON_WIDTH = { '--sidebar-width-icon': '4rem' } as CSSProperties;
/** With the top row the phone's navigation reaches up to here, as in member-frame.module.css. */
const TOP_NAVIGATION_FROM = 900;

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
      className={mode === 'bottom' ? 'size-11 shrink-0' : 'hidden size-11 shrink-0 md:inline-flex'}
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
    <Sidebar collapsible="icon" className="shrink-0 border-r">
      <div data-testid={sidebarTestId} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="[&_a]:min-h-11 group-data-[state=collapsed]:[&_[data-sidebar=header]]:m-0 group-data-[state=collapsed]:[&_[data-sidebar=header]]:p-0">
          {brand}
        </div>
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
  const staffDockInFlow = mobileNavigation === 'bottom' && theme === 'staff';
  const { moreSheet, topNavigation } = props;
  const [mobilePanel, setMobilePanel] = useState<'more' | 'sidebar'>('more');
  const pendingOpener = useRef<PendingSheetOpener | null>(null);
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    if (pageTakesFocus()) focusPageRegion(page.current);
  }, [props.pathname]);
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
      page={page}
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
      style={ICON_WIDTH}
      mobileBreakpoint={topNavigation ? TOP_NAVIGATION_FROM : undefined}
    >
      {!topNavigation && <RoleShellDesktopSidebar {...props} />}
      <div
        className={withTheme(
          'bg-mesh flex min-h-svh min-w-0 flex-1 flex-col',
          theme && `relative ${styles.frame}`
        )}
      >
        {theme && <div aria-hidden="true" data-wp18-theme={theme} className={styles.ground} />}
        <header
          data-role-shell-header=""
          data-wp18-theme={theme}
          className={withTheme(
            'sticky top-0 z-30 flex min-h-16 min-w-0 flex-wrap items-center gap-2 border-b bg-background/95 py-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] backdrop-blur-xl',
            theme && `${styles.header} max-[360px]:has-[[data-role-shell-audience]]:gap-x-0`
          )}
        >
          {!topNavigation && (
            <RoleShellHeaderTrigger
              mode={mobileNavigation}
              labels={labels}
              pendingOpener={pendingOpener}
              onOpen={() => setMobilePanel('sidebar')}
            />
          )}
          {mobileNavigation === 'drawer' && mobileNavigationControl}
          {theme && props.brand}
          {topNavigation}
          {/* The themed header names the place by its marked entry; the label stays for screen readers. */}
          <div className={theme ? 'sr-only' : 'min-w-0 flex-1 break-words'}>{context}</div>
          {/* A themed header is one line; without a theme the controls keep their own row on a phone. */}
          <div
            className={
              theme
                ? 'flex min-w-0 max-w-full flex-wrap items-center gap-2 [&_button]:min-h-11 [&_button]:min-w-11'
                : 'flex w-full min-w-0 max-w-full flex-wrap items-center gap-2 md:w-auto [&_button]:min-h-11 [&_button]:min-w-11'
            }
          >
            {tools}
            {account}
          </div>
        </header>
        <main
          ref={page}
          data-density={props.density}
          className={withTheme(
            mobileNavigation === 'bottom'
              ? 'min-w-0 flex-1 outline-none pb-[calc(7rem+env(safe-area-inset-bottom))] md:p-8 md:pt-6'
              : 'min-w-0 flex-1 outline-none md:p-8 md:pt-6',
            theme && styles.main
          )}
        >
          {children}
        </main>
        {staffDockInFlow && mobileNavigationControl}
      </div>
      {mobileNavigation === 'bottom' && !staffDockInFlow && mobileNavigationControl}
    </SidebarProvider>
  );
}
