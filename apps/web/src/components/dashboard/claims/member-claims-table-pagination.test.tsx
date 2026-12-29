import { FIXTURE_MEMBER_VIEWER } from '@/test/fixtures/claims-list-wire';
import { fetchClaims, type ClaimsListResponse } from '@/lib/api/claims';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberClaimsTable } from './member-claims-table';
import { mockClaims, navigation, resetUnitNavigation } from './member-claims-table-test-support';

const loadMocks = vi.hoisted(() => () => import('./member-claims-table-test-support'));
vi.mock('next/navigation', async () => (await loadMocks()).unitNextNavigationMock());
vi.mock('next-intl', async () => (await loadMocks()).intlMock());
vi.mock('@/i18n/routing', async () => (await loadMocks()).routingMock());
vi.mock('./claim-status-badge', async () => (await loadMocks()).claimStatusBadgeMock());
vi.mock('@/lib/api/claims', async () => (await loadMocks()).claimsApiMock());

const hoisted = navigation;
const read = vi.mocked(fetchClaims);

function settled(page = 1): ClaimsListResponse {
  return {
    success: true,
    claims: mockClaims,
    totalPages: 3,
    totalCount: 30,
    perPage: 10,
    page,
  };
}

describe('MemberClaimsTable', () => {
  beforeEach(resetUnitNavigation);

  it('shows deterministic pending feedback when pagination changes page', async () => {
    read.mockResolvedValue(settled());

    render(<MemberClaimsTable viewer={FIXTURE_MEMBER_VIEWER} phases={{}} />);

    fireEvent.click(await screen.findByTestId('member-claims-page-next'));

    expect(hoisted.push).toHaveBeenCalledWith('/member/claims?page=2', { scroll: false });
    expect(screen.getByRole('region')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('Flight Delay')).toBeNull();
    expect(screen.getByTestId('member-claims-pagination-pending')).toHaveTextContent(
      'Processing...'
    );
  });

  it('keeps current and pending pagination controls inert', async () => {
    hoisted.searchParams = new URLSearchParams('page=2&search=claim');
    read.mockResolvedValue(settled(2));

    render(<MemberClaimsTable viewer={FIXTURE_MEMBER_VIEWER} phases={{}} />);

    fireEvent.click(await screen.findByTestId('member-claims-page-next'));
    const previous = screen.getByTestId('member-claims-page-previous');
    expect(previous).toHaveAttribute('href', '/member/claims?search=claim');
    expect(fireEvent.click(previous)).toBe(false);
    expect(fireEvent.click(previous, { ctrlKey: true })).toBe(false);

    expect(hoisted.push).toHaveBeenCalledTimes(1);
    expect(hoisted.push).toHaveBeenCalledWith('/member/claims?page=3&search=claim', {
      scroll: false,
    });
    expect(screen.getByTestId('member-claims-page-previous')).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });
  it('drops old facts even when a page navigation runs past its feedback timeout', async () => {
    read.mockResolvedValueOnce(settled()).mockImplementation(() => new Promise(() => {}));
    const view = render(<MemberClaimsTable viewer={FIXTURE_MEMBER_VIEWER} phases={{}} />);
    const next = await screen.findByTestId('member-claims-page-next');
    vi.useFakeTimers();
    try {
      next.focus();
      fireEvent.click(next);
      act(() => vi.advanceTimersByTime(10_000));
      expect(screen.queryByText('Flight Delay')).toBeNull();
      expect(screen.getByRole('region')).toHaveFocus();
      expect(screen.getByText('Loading...')).toBeVisible();

      hoisted.searchParams = new URLSearchParams('page=2');
      view.rerender(<MemberClaimsTable viewer={FIXTURE_MEMBER_VIEWER} phases={{}} />);
      expect(screen.getByText('Loading...')).toBeVisible();
      expect(screen.queryByText('Flight Delay')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
