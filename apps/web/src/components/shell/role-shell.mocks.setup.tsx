import type { ComponentProps } from 'react';
import { vi } from 'vitest';

/** Module mocks shared by the role-shell tests (import this before the shells). */
export const state = {
  pathname: '/member',
  query: '',
  mobile: true,
  locale: 'sq',
  replace: vi.fn(),
  // A spy, never a property write: the tenant guard reads `state.query` only while nothing writes `state`.
  breakpoint: vi.fn(),
  signOut: vi.fn(),
  logout: vi.fn(),
  useSession: vi.fn(),
  canAccessAdmin: vi.fn(),
};
vi.mock('@interdomestik/ui/hooks/use-mobile', () => ({
  useIsMobile: (breakpoint?: number) => {
    state.breakpoint(breakpoint);
    return state.mobile;
  },
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(state.query),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({
    children,
    prefetch: _prefetch,
    ...props
  }: ComponentProps<'a'> & { prefetch?: boolean }) => <a {...props}>{children}</a>,
  usePathname: () => state.pathname,
  useRouter: () => ({ replace: state.replace }),
}));
vi.mock('next-intl', () => ({
  useLocale: () => state.locale,
  useTranslations: () => (key: string) => key,
}));
vi.mock('@/actions/admin-access', () => ({ canAccessAdmin: state.canAccessAdmin }));
vi.mock('@/lib/auth-client', () => ({
  authClient: { useSession: state.useSession, signOut: state.signOut },
}));
vi.mock('@/lib/auth/logout', () => ({ signOutAndRedirectToLogin: state.logout }));
vi.mock('@/components/notifications', () => ({
  NotificationBell: () => <button>Notifications</button>,
}));
vi.mock('@/components/dashboard/command-menu-trigger', () => ({
  CommandMenuTrigger: () => <button>Search</button>,
}));
vi.mock('@/components/dashboard/portal-surface-indicator', () => ({
  PortalSurfaceIndicator: () => <span>Member portal</span>,
}));
