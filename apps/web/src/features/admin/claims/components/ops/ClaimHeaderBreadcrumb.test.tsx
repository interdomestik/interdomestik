import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaimHeaderBreadcrumb } from './ClaimHeaderBreadcrumb';
import { headerClaim } from './ClaimHeader.test-support';
import type { ClaimOpsDetail } from '../../types';

const copyText = vi.hoisted(() => vi.fn());

vi.mock('next-intl', async () =>
  (await import('./ClaimHeader.test-support')).headerTranslationsMock()
);
vi.mock('@/i18n/routing', async () =>
  (await import('./ClaimHeader.test-support')).headerRoutingMock()
);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('./clipboard', () => ({ copyText }));

const CANONICAL = 'admin.claims_page.header.copy_canonical_link';
const TRACEABLE = 'admin.claims_page.header.copy_traceable_link';

function renderBreadcrumb(claim: Partial<ClaimOpsDetail>) {
  render(
    <ClaimHeaderBreadcrumb
      claim={{ ...headerClaim, ...claim } as ClaimOpsDetail}
      backHref="/admin/claims"
      memberProfileHref="/admin/users/member-1"
      activeLocale="sq"
    />
  );
}

describe('ClaimHeaderBreadcrumb canonical claim path', () => {
  beforeEach(() => {
    copyText.mockReset().mockResolvedValue(true);
  });

  it.each([
    ['case:42', '/sq/admin/claims/case%3A42'],
    ['a/b', '/sq/admin/claims/a%2Fb'],
  ])('copies the canonical URL of id %j as one encoded segment', (id, path) => {
    renderBreadcrumb({ id, claimNumber: null });

    fireEvent.click(screen.getByRole('button', { name: CANONICAL }));

    expect(copyText).toHaveBeenCalledWith(`${window.location.origin}${path}`);
    expect(screen.getByRole('link', { name: headerClaim.code })).toHaveAttribute(
      'href',
      path.replace('/sq', '')
    );
  });

  it('offers no canonical link or copy target for the id ..', () => {
    renderBreadcrumb({ id: '..', claimNumber: null });

    expect(screen.queryByRole('button', { name: CANONICAL })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: TRACEABLE })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: headerClaim.code })).not.toBeInTheDocument();
    expect(screen.getByText(headerClaim.code)).toBeInTheDocument();
  });
});
