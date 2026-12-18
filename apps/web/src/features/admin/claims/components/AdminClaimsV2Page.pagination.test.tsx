import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AdminClaimsV2Response } from '../types';
import { STATS, ZERO_STATS, okResponse } from './__tests__/admin-claims-page-fixtures';
import AdminClaimsV2Page from './AdminClaimsV2Page';

const state = vi.hoisted(() => ({ getSession: vi.fn(), getAdminClaimsV2: vi.fn() }));

vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: state.getSession } } }));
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
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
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
    getAdminClaimsV2: state.getAdminClaimsV2,
  };
});
vi.mock('@/components/admin/admin-page-header', () => ({ AdminPageHeader: () => null }));
vi.mock('@/components/admin/admin-users-read-recovery', () => ({
  AdminUsersReadRecovery: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/admin/claims/claims-filters', () => ({ AdminClaimsFilters: () => null }));
vi.mock('./ClaimsLifecycleTabs', () => ({ ClaimsLifecycleTabs: () => null }));
vi.mock('./ClaimsOperationalList', () => ({ ClaimsOperationalList: () => null }));
vi.mock('./ops/OpsCenterPage', () => ({ default: () => null }));

async function renderPage(params: Record<string, string | string[] | undefined> = {}) {
  const element = (await AdminClaimsV2Page({
    searchParams: Promise.resolve(params),
  })) as ReactElement;
  return render(element);
}

function onPage(page: number, totalPages: number): AdminClaimsV2Response {
  const response = okResponse([{ id: 'c-1' }], STATS, totalPages, totalPages * 20);
  return response.kind === 'ok'
    ? { ...response, pagination: { ...response.pagination, page } }
    : response;
}

describe('AdminClaimsV2Page paging', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.getSession.mockResolvedValue({
      session: { id: 'session-1' },
      user: { id: 'user-1', tenantId: 'tenant-1', role: 'admin' },
    });
  });

  it('links the first of several pages only forward', async () => {
    state.getAdminClaimsV2.mockResolvedValue(okResponse([{ id: 'c-1' }], STATS, 3));
    await renderPage();

    expect(screen.queryByRole('link', { name: 'previous' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'next' })).toHaveAttribute(
      'href',
      '/admin/claims?page=2'
    );
  });

  it('keeps the read list filters on both page links', async () => {
    state.getAdminClaimsV2.mockResolvedValue(onPage(2, 3));
    await renderPage({ page: '2', lifecycle: 'legal', search: 'ana', poolAnchor: 'x' });

    expect(screen.getByRole('link', { name: 'previous' })).toHaveAttribute(
      'href',
      '/admin/claims?lifecycle=legal&search=ana'
    );
    expect(screen.getByRole('link', { name: 'next' })).toHaveAttribute(
      'href',
      '/admin/claims?lifecycle=legal&search=ana&page=3'
    );
  });

  it('offers a way back from a page past the end without the page summary', async () => {
    state.getAdminClaimsV2.mockResolvedValue(onPage(9, 1));
    await renderPage({ page: '9' });

    expect(screen.getByRole('link', { name: 'previous' })).toHaveAttribute('href', '/admin/claims');
    expect(screen.queryByText(/pagination_info/)).not.toBeInTheDocument();
  });

  it('shows no paging for an empty single-page result', async () => {
    state.getAdminClaimsV2.mockResolvedValue(okResponse([], ZERO_STATS));
    await renderPage();

    expect(screen.queryByTestId('admin-claims-pagination')).not.toBeInTheDocument();
  });
});
