import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaimHeader } from './ClaimHeader';
import { headerClaim } from './ClaimHeader.test-support';

const search = vi.hoisted(() => ({ value: '' }));

vi.mock('next-intl', async () =>
  (await import('./ClaimHeader.test-support')).headerTranslationsMock()
);
vi.mock('next/navigation', async () =>
  (await import('./ClaimHeader.test-support')).headerNavigationMock(() => search.value)
);
vi.mock('@/i18n/routing', async () =>
  (await import('./ClaimHeader.test-support')).headerRoutingMock()
);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../shared/ClaimOriginBadges', () => ({ ClaimOriginBadges: () => null }));
vi.mock('../shared/InfoPill', () => ({ InfoPill: () => null }));

const memberHrefs = () =>
  screen
    .getAllByRole('link')
    .map(link => link.getAttribute('href') ?? '')
    .filter(href => href.includes('/admin/users/') || href.includes('/admin/members/'));

// 1a n37: from an admin case, the claimant's name and number open that member's own profile.
describe('ClaimHeader member profile links', () => {
  beforeEach(() => {
    search.value = '';
  });

  it('links the member name to the profile and the member number to its resolver', () => {
    render(<ClaimHeader claim={headerClaim} locale="sq" />);

    expect(screen.getByRole('link', { name: 'Member' })).toHaveAttribute(
      'href',
      '/admin/users/member-1'
    );
    expect(screen.getByRole('link', { name: 'MEM-2026-000002' })).toHaveAttribute(
      'href',
      '/admin/members/number/MEM-2026-000002'
    );
  });

  it('keeps only the profile link when the member has no number', () => {
    render(<ClaimHeader claim={{ ...headerClaim, memberNumber: null }} locale="sq" />);

    expect(memberHrefs()).toEqual(['/admin/users/member-1']);
  });

  it('never carries a tenantId query into the member links', () => {
    search.value = 'tenantId=tenant_ks';
    render(<ClaimHeader claim={headerClaim} locale="sq" />);

    expect(memberHrefs().length).toBeGreaterThan(0);
    expect(memberHrefs().some(href => href.includes('tenantId'))).toBe(false);
  });
});
