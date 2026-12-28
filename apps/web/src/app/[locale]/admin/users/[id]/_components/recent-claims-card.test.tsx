import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RecentClaimsCard } from './recent-claims-card';

vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn(() => Promise.resolve((key: string) => key)),
}));

vi.mock('./utils', () => ({
  formatDate: () => '2025-12-22',
}));

// Mock Link
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

// Mock ClaimStatusBadge
vi.mock('@/components/dashboard/claims/claim-status-badge', () => ({
  ClaimStatusBadge: ({ status }: { status: string }) => <span>{status}</span>,
}));

describe('RecentClaimsCard', () => {
  const mockClaims = [
    {
      id: 'c1',
      title: 'Claim 1',
      status: 'submitted',
      claimAmount: '100',
      currency: 'EUR',
      createdAt: new Date(),
    },
  ];

  it('renders claims list', async () => {
    const jsx = await RecentClaimsCard({ locale: 'en', recentClaims: mockClaims });
    render(jsx);

    expect(screen.getByRole('heading', { name: 'sections.recent_claims' })).toBeInTheDocument();
    expect(screen.getByText('Claim 1')).toBeInTheDocument();
    expect(screen.getByText('100 EUR')).toBeInTheDocument();
  });

  it('links each recent claim to its admin case detail with a claim-specific label', async () => {
    const jsx = await RecentClaimsCard({
      locale: 'en',
      recentClaims: mockClaims,
      queryString: 'tenantId=tenant-1&search=ana',
    });
    render(jsx);

    const link = screen.getByRole('link', { name: 'actions.view_claim: Claim 1' });
    expect(link).toHaveAttribute('href', '/admin/claims/c1?tenantId=tenant-1&search=ana');
    expect(screen.queryByRole('link', { name: 'view' })).not.toBeInTheDocument();
  });

  it('renders no link for a claim without an id instead of an empty case target', async () => {
    const jsx = await RecentClaimsCard({
      locale: 'en',
      recentClaims: [{ ...mockClaims[0], id: '', title: 'Claim without id' }],
    });
    render(jsx);

    expect(screen.getByText('Claim without id')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(document.querySelector('a[href^="/admin/claims"]')).toBeNull();
  });

  it('links a hostile id as one encoded segment and renders no link for a dot id', async () => {
    const jsx = await RecentClaimsCard({
      locale: 'en',
      recentClaims: [
        { ...mockClaims[0], id: 'case:42', title: 'Colon' },
        { ...mockClaims[0], id: 'a/b', title: 'Slash' },
        { ...mockClaims[0], id: '..', title: 'Dots' },
      ],
    });
    render(jsx);

    expect(screen.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual([
      '/admin/claims/case%3A42',
      '/admin/claims/a%2Fb',
    ]);
    expect(screen.getByText('Dots')).toBeInTheDocument();
  });

  it('renders empty state', async () => {
    const jsx = await RecentClaimsCard({ locale: 'en', recentClaims: [] });
    render(jsx);

    expect(screen.getByText('labels.no_claims')).toBeInTheDocument();
  });
});
