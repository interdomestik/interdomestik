import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({ getClaimTimeline: vi.fn() }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/sq/member/claims/claim-1',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/features/claims/timeline', () => ({ getClaimTimeline: hoisted.getClaimTimeline }));
vi.mock('@/lib/branch-manager-message-boundary', () => ({
  deniesClaimMessageContent: () => false,
}));
vi.mock('@interdomestik/database/tenant-authority', () => ({
  readTenantAuthority: () => ({ principal: { role: 'member' } }),
}));

import { ClaimTimeline } from './ClaimTimeline';
import { ClaimTimelineSection } from './ClaimTimelineSection';

describe('ClaimTimeline: a failed read is not an empty timeline (1a w56)', () => {
  it('shows the read error and a retry link to this page', () => {
    render(<ClaimTimeline entries={[]} readFailed />);

    expect(screen.getByRole('alert')).toHaveTextContent('read_failed');
    expect(screen.getByRole('link', { name: 'tryAgain' })).toHaveAttribute(
      'href',
      '/sq/member/claims/claim-1'
    );
    expect(screen.queryByText('empty')).toBeNull();
  });

  it('shows the empty timeline only for a successful empty read', () => {
    render(<ClaimTimeline entries={[]} />);

    expect(screen.getByText('empty')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    [{ claimId: 'claim-1', entries: [], readFailed: true }, true],
    [{ claimId: 'claim-1', entries: [] }, false],
  ])('ClaimTimelineSection passes the read outcome on (%j)', async (timeline, readFailed) => {
    hoisted.getClaimTimeline.mockResolvedValueOnce(timeline);
    const element = await ClaimTimelineSection({
      claimId: 'claim-1',
      authority: {} as never,
      viewerRole: 'member',
    });

    expect((element.props as { readFailed: boolean }).readFailed).toBe(readFailed);
  });
});
