import { vi } from 'vitest';

// Shared module mocks for the mounted staff claims page tests. Importing this module registers
// them (Vitest hoists these vi.mock calls within this module, ahead of the page import that
// follows in each suite), so the suites share one mock set instead of repeating it. Each suite
// keeps its own routing mock and chooses the page copy with `setPageCopy`.
const hoisted = vi.hoisted(() => ({
  authorize: vi.fn(),
  getSession: vi.fn(),
  getClaims: vi.fn(),
  getAttention: vi.fn(),
  countClaims: vi.fn(),
  copy: { locale: 'en', messages: {} as Record<string, unknown> },
}));
export const pageMocks = hoisted;

/** The page copy comes from real catalogues for `locale` (the shared setup mocks next-intl). */
export function setPageCopy(locale: string, messages: Record<string, unknown>) {
  hoisted.copy = { locale, messages };
}

vi.mock('@/features/staff/claims/server/authorize-staff-claim-page', () => ({
  authorizeStaffClaimPage: hoisted.authorize,
}));
vi.mock('@/components/shell/session', () => ({
  getSessionSafe: hoisted.getSession,
  requireSessionOrRedirect: (session: unknown) => session,
}));
vi.mock('@interdomestik/domain-claims', () => ({
  ACTIONABLE_CLAIM_STATUSES: ['submitted', 'verification', 'evaluation', 'negotiation', 'court'],
  countStaffClaims: hoisted.countClaims,
  getStaffClaimsList: hoisted.getClaims,
  getAssignedStaffClaimAttention: hoisted.getAttention,
  parseDiasporaOriginFilter: (value?: string | null) => (value === 'diaspora' ? 'diaspora' : 'all'),
}));
vi.mock('@/components/dashboard/claims/claim-status-badge', () => ({
  ClaimStatusBadge: ({ status }: Readonly<{ status: string | null }>) => <span>{status}</span>,
}));
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl');
  return {
    setRequestLocale: vi.fn(),
    getTranslations: vi.fn((args: Readonly<{ locale: string; namespace: string }>) =>
      Promise.resolve(createTranslator({ ...hoisted.copy, namespace: args.namespace as never }))
    ),
  };
});
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('notFound');
  },
}));
