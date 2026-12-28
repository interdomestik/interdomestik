import { loadMessagesForNamespaces } from '@/i18n/messages';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import { expect, vi } from 'vitest';
import type { AdminOverviewReadModel } from '@/features/admin/overview/server/get-admin-overview-data';
import AdminOverviewPage from './page';

type MockSession = {
  user: {
    id: string;
    role: string;
    tenantId: string;
    branchId?: string | null;
  };
};

vi.unmock('next-intl');

function loadOverviewMessages(locale: string) {
  return loadMessagesForNamespaces(
    locale,
    [
      'admin-claims',
      'admin-dashboard',
      'admin-failed-deliveries',
      'admin-leads',
      'claims',
      'common',
      'dashboard',
      'nav',
    ],
    { strict: true }
  );
}

const hoisted = vi.hoisted(() => ({
  getSessionSafeMock: vi.fn<() => Promise<MockSession | null>>(() =>
    Promise.resolve({
      user: { id: 'admin-mk', role: 'admin', tenantId: 'tenant_mk' },
    })
  ),
  authorizeSessionUserTenantMock: vi.fn(),
  getAdminOverviewDataMock: vi.fn(() =>
    Promise.resolve({
      kpis: {
        totalMembers: 5,
        totalAgents: 4,
        totalActiveClaims: 2,
        claimsUpdatedLast24h: 2,
      },
      claimsByStage: [{ stage: 'submitted', count: 2 }],
      claimsByBranch: [{ branchId: 'mk_branch_a', branchName: 'MK Branch A (Main)', count: 2 }],
      queueCounts: { unassignedClaims: 0, paymentVerification: 0 as number | '100+' },
      oldestUnassignedClaim: null as AdminOverviewReadModel['oldestUnassignedClaim'],
      verificationPreview: [] as AdminOverviewReadModel['verificationPreview'],
    })
  ),
  listFailedMock: vi.fn(),
  notFoundMock: vi.fn(() => null),
  redirectMock: vi.fn(() => null),
  setRequestLocaleMock: vi.fn(),
}));

export { hoisted };

export const SESSION_AUTHORITY = Object.freeze({ authority: 'session-mk' });

export function resetOverviewMocks() {
  vi.clearAllMocks();
  hoisted.listFailedMock.mockResolvedValue({ success: false });
  hoisted.getSessionSafeMock.mockResolvedValue({
    user: {
      id: 'admin-mk',
      role: 'admin',
      tenantId: 'tenant_mk',
    },
  });
  hoisted.authorizeSessionUserTenantMock.mockResolvedValue(SESSION_AUTHORITY);
}

vi.mock('@/actions/notification-deliveries', () => ({
  listFailedNotificationDeliveries: hoisted.listFailedMock,
}));

vi.mock('@/components/shell/session', () => ({
  getSessionSafe: hoisted.getSessionSafeMock,
}));

vi.mock('@/lib/tenant-authority.server', () => ({
  authorizeSessionUserTenant: hoisted.authorizeSessionUserTenantMock,
}));

vi.mock('@/features/admin/overview/server/get-admin-overview-data', () => ({
  getAdminOverviewData: hoisted.getAdminOverviewDataMock,
}));

vi.mock('@/i18n/routing', () => ({
  routing: { defaultLocale: 'sq' },
  Link: ({
    children,
    href,
    prefetch,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
    prefetch?: boolean;
  }) => (
    <a href={href} data-prefetch={prefetch} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('next/navigation', () => ({
  notFound: hoisted.notFoundMock,
  redirect: hoisted.redirectMock,
}));

vi.mock('next-intl/server', () => ({
  getTranslations: async ({ locale, namespace }: { locale: string; namespace?: string }) =>
    createTranslator({ locale, namespace, messages: await loadOverviewMessages(locale) }),
  setRequestLocale: hoisted.setRequestLocaleMock,
}));

export function openSummary() {
  const summary = screen.getByTestId('admin-home-summary');
  expect(summary).not.toHaveAttribute('open');
  fireEvent.click(within(summary).getByText('Преглед', { selector: 'summary span' }));
  expect(summary).toHaveAttribute('open');
  return summary;
}

export async function renderOverview(locale = 'mk') {
  const tree = await AdminOverviewPage({ params: Promise.resolve({ locale }) });
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={await loadOverviewMessages(locale)}
      timeZone="Europe/Skopje"
    >
      {tree}
    </NextIntlClientProvider>
  );
}
