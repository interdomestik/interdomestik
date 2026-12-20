import { vi } from 'vitest';

/** Module mocks shared by the AdminUserDetailV2Page tests (import before the page). */
export const h = { load: vi.fn(), card: vi.fn() };
vi.mock('@/components/crm/office-member-history', () => ({
  OfficeMemberHistory: ({ member }: { member: { id: string } }) =>
    `office-member-history:${member.id}`,
}));
vi.mock('@/app/[locale]/admin/users/[id]/_core', () => ({
  getAdminUserProfileCore: (...args: unknown[]) => h.load(...args),
}));
vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn(() => Promise.resolve((key: string) => key)),
  setRequestLocale: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('notFound');
  },
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('@/app/[locale]/admin/users/[id]/_components/membership-info-card', () => ({
  MembershipInfoCard: (props: unknown) => h.card(props),
}));
vi.mock('@/app/[locale]/admin/users/[id]/_components/admin-user-roles-panel', () => ({
  AdminUserRolesPanel: () => null,
}));
vi.mock('@/app/[locale]/admin/users/[id]/_components/agent-info-card', () => ({
  AgentInfoCard: () => null,
}));
vi.mock('@/app/[locale]/admin/users/[id]/_components/preferences-card', () => ({
  PreferencesCard: () => null,
}));
vi.mock('@/app/[locale]/admin/users/[id]/_components/claims-stats-card', () => ({
  ClaimsStatsCard: () => null,
}));
vi.mock('@/app/[locale]/admin/users/[id]/_components/recent-claims-card', () => ({
  RecentClaimsCard: () => null,
}));
vi.mock('@/app/[locale]/admin/users/[id]/_components/user-profile-header', () => ({
  UserProfileHeader: () => null,
}));
