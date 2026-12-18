import { vi } from 'vitest';

// Shared module mocks for the mounted staff claims page tests. Each test file registers them with
// `vi.mock(path, async () => (await import('./staff-claims-page.test-mocks')).<factory>())`, so the
// suites share one mock set instead of repeating it.
export const pageMocks = {
  authorize: vi.fn(),
  getSession: vi.fn(),
  getClaims: vi.fn(),
  getAttention: vi.fn(),
  countClaims: vi.fn(),
};

export const authorizeModule = () => ({ authorizeStaffClaimPage: pageMocks.authorize });

export const sessionModule = () => ({
  getSessionSafe: pageMocks.getSession,
  requireSessionOrRedirect: (session: unknown) => session,
});

export const domainClaimsModule = () => ({
  ACTIONABLE_CLAIM_STATUSES: ['submitted', 'verification', 'evaluation', 'negotiation', 'court'],
  countStaffClaims: pageMocks.countClaims,
  getStaffClaimsList: pageMocks.getClaims,
  getAssignedStaffClaimAttention: pageMocks.getAttention,
  parseDiasporaOriginFilter: (value?: string | null) => (value === 'diaspora' ? 'diaspora' : 'all'),
});

export const statusBadgeModule = () => ({
  ClaimStatusBadge: ({ status }: Readonly<{ status: string | null }>) => <span>{status}</span>,
});

export const navigationModule = () => ({
  notFound: () => {
    throw new Error('notFound');
  },
});

/** The shared setup mocks next-intl; the page copy comes from real catalogues for `locale`. */
export async function intlServerModule(locale: string, messages: Record<string, unknown>) {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl');
  return {
    setRequestLocale: vi.fn(),
    getTranslations: vi.fn((args: Readonly<{ locale: string; namespace: string }>) =>
      Promise.resolve(createTranslator({ locale, messages, namespace: args.namespace as never }))
    ),
  };
}
