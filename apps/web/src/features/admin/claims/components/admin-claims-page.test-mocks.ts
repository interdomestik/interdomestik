import { vi } from 'vitest';

// Shared page-level mocks for the AdminClaimsV2Page tests. Import this module before the page so
// the mocks are registered first.
const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getAdminClaimsV2: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('next-intl/server', () => ({
  getTranslations: () =>
    Promise.resolve((key: string, values?: Record<string, unknown>) =>
      values ? `${key}:${JSON.stringify(values)}` : key
    ),
}));
// Real visibility policy (canViewAdminClaims); only the DB-backed loader is replaced.
vi.mock('../server', async () => {
  const visibility = await vi.importActual<typeof import('../server/claimVisibility')>(
    '../server/claimVisibility'
  );
  return {
    canViewAdminClaims: visibility.canViewAdminClaims,
    resolveClaimsVisibility: visibility.resolveClaimsVisibility,
    getAdminClaimsV2: mocks.getAdminClaimsV2,
  };
});

export const state = mocks;
