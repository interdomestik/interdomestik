// Load the actual Billing registry during collection, before the route tests' timers start.
import '@interdomestik/domain-membership-billing/member-import/portal';
import { beforeEach, vi } from 'vitest';
import type { ReactNode } from 'react';

const pageMocks = vi.hoisted(() => ({
  setRequestLocale: vi.fn(),
  getSession: vi.fn(),
  runtime: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('next-intl/server', () => ({
  setRequestLocale: pageMocks.setRequestLocale,
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('next/navigation', () => ({ notFound: pageMocks.notFound }));
// Keep the real registrar and session reader below the page.
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: pageMocks.getSession } } }));
vi.mock('@/actions/member-import/synthetic-context.server', () => ({
  isSyntheticImportRuntime: pageMocks.runtime,
}));
vi.mock('@/lib/runtime-environment', () => ({ releaseClass: () => 'local-e2e' }));

export { pageMocks };

export const importPageParams = () => ({ params: Promise.resolve({ locale: 'mk' }) });

export function installImportPageMocks() {
  beforeEach(() => {
    vi.clearAllMocks();
    pageMocks.runtime.mockReturnValue(true);
  });
}

export function signInAs(role: string) {
  pageMocks.getSession.mockResolvedValue({ user: { id: 'u', role, tenantId: 'tenant_ks' } });
}

export function tenantlessSession(role: string) {
  pageMocks.getSession.mockResolvedValue({ user: { id: 'u', role } });
}

export function leaveSyntheticRuntime(role: string) {
  signInAs(role);
  pageMocks.runtime.mockReturnValue(false);
}

export function signInOutsideImportRegistry(role: string) {
  const user = { id: 'u', role, tenantId: 'tenant_al' };
  const session = {
    user,
    session: { id: 'session-al', userId: user.id, expiresAt: new Date(Date.now() + 60_000) },
  };
  pageMocks.getSession.mockResolvedValue(session);
  return session;
}
