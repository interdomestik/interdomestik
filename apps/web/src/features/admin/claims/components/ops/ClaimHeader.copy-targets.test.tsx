import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ClaimHeader } from './ClaimHeader';
import { headerClaim } from './ClaimHeader.test-support';

vi.mock('next-intl', async () =>
  (await import('./ClaimHeader.test-support')).headerTranslationsMock()
);
vi.mock('next/navigation', async () =>
  (await import('./ClaimHeader.test-support')).headerNavigationMock()
);
vi.mock('@/i18n/routing', async () =>
  (await import('./ClaimHeader.test-support')).headerRoutingMock()
);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../shared/ClaimOriginBadges', () => ({ ClaimOriginBadges: () => null }));
vi.mock('../shared/InfoPill', () => ({ InfoPill: () => null }));

const claim = headerClaim;

describe('ClaimHeader copy targets', () => {
  it('gives every labelled copy button a 44px phone target and the compact desktop size', () => {
    render(<ClaimHeader claim={claim} locale="sq" />);

    const names = [
      'admin.claims_page.header.copy_traceable_link',
      'admin.claims_page.header.copy_canonical_link',
      'admin.claims_page.copy_member_number',
      'admin.claims_page.copy_member_link',
    ];
    for (const name of names) {
      expect(screen.getByRole('button', { name })).toHaveClass(
        'size-11',
        'sm:size-auto',
        'sm:inline-block'
      );
    }
  });

  it('lets the breadcrumb wrap so the larger phone targets never overflow', () => {
    render(<ClaimHeader claim={claim} locale="sq" />);

    expect(
      screen.getByRole('navigation', { name: 'admin.claims_page.header.breadcrumb' })
    ).toHaveClass('flex-wrap');
  });
});
