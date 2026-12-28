import { FIXTURE_MEMBER_VIEWER } from '@/test/fixtures/claims-list-wire';
import { useQuery } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberClaimsTable } from './member-claims-table';
import { mockClaims, resetUnitNavigation } from './member-claims-table-test-support';

const loadMocks = vi.hoisted(() => () => import('./member-claims-table-test-support'));
vi.mock('@tanstack/react-query', async original => (await loadMocks()).reactQueryMock(original));
vi.mock('next/navigation', async () => (await loadMocks()).unitNextNavigationMock());
vi.mock('next-intl', async () => (await loadMocks()).intlMock());
vi.mock('@/i18n/routing', async () => (await loadMocks()).routingMock());
vi.mock('./claim-status-badge', async () => (await loadMocks()).claimStatusBadgeMock());
vi.mock('@/lib/api/claims', async () => (await loadMocks()).claimsApiMock());

const mockUseQuery = vi.mocked(useQuery);

describe('MemberClaimsTable', () => {
  beforeEach(resetUnitNavigation);

  it('renders loading state', () => {
    mockUseQuery.mockReturnValue({
      data: null,
      isLoading: true,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useQuery>);

    render(<MemberClaimsTable viewer={FIXTURE_MEMBER_VIEWER} phases={{}} />);
    const status = screen.getByRole('status');
    const region = screen.getByRole('region');
    expect(status).toHaveTextContent('Loading...');
    expect(status).toBeInstanceOf(HTMLOutputElement);
    expect(status).not.toHaveAttribute('aria-busy');
    expect(region).toHaveAttribute('aria-busy', 'true');
    expect(region).toContainElement(status);
    expect(status.closest('[data-slot="state-block"]')?.parentElement).toHaveClass(
      'rounded-[var(--radius-panel)]'
    );
  });

  it('renders error state', async () => {
    const refetch = vi.fn().mockResolvedValue({ isSuccess: false });
    mockUseQuery.mockReturnValue({
      data: null,
      isLoading: false,
      isError: true,
      refetch,
    } as unknown as ReturnType<typeof useQuery>);

    render(<MemberClaimsTable viewer={FIXTURE_MEMBER_VIEWER} phases={{}} />);
    expect(screen.getByText('An error occurred')).toBeInTheDocument();
    expect(screen.getByText('Try Again')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('An error occurred');
    expect(screen.getByRole('alert').parentElement).toHaveClass('rounded-[var(--radius-panel)]');
    const retry = screen.getByRole('button', { name: 'Try Again' });
    expect(retry).toHaveAttribute('type', 'button');
    fireEvent.click(retry);
    await waitFor(() => expect(retry).toHaveTextContent('Try Again'));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('renders empty state', () => {
    mockUseQuery.mockReturnValue({
      data: { claims: [], totalPages: 0 },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useQuery>);

    const { unmount } = render(<MemberClaimsTable viewer={FIXTURE_MEMBER_VIEWER} phases={{}} />);
    expect(screen.getByText('No claims yet')).toBeInTheDocument();
    expect(screen.getByText('Start by creating your first claim')).toBeInTheDocument();
    expect(screen.getByTestId('member-claims-empty')).toHaveClass('rounded-[var(--radius-panel)]');
    expect(screen.getByRole('link', { name: 'Create First Claim' })).toHaveAttribute(
      'href',
      '/member/claims/new'
    );
    unmount();

    // The server-resolved entry replaces the dead-end intake for members without access.
    render(
      <MemberClaimsTable
        viewer={FIXTURE_MEMBER_VIEWER}
        phases={{}}
        newCaseHref="/member/membership"
        newCaseLabel="View Plans"
      />
    );
    expect(screen.getByRole('link', { name: 'View Plans' })).toHaveAttribute(
      'href',
      '/member/membership'
    );
  });

  it('renders claims table with data', async () => {
    mockUseQuery.mockReturnValue({
      data: { claims: mockClaims, totalPages: 1 },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useQuery>);

    render(<MemberClaimsTable viewer={FIXTURE_MEMBER_VIEWER} phases={{}} />);

    await waitFor(() => {
      expect(screen.getByText('Car Accident')).toBeInTheDocument();
      expect(screen.getByText('State Farm')).toBeInTheDocument();
    });
    expect(screen.getByRole('table')).toHaveClass('block');
    expect(screen.getByRole('table').querySelector('thead')).toHaveClass('sr-only');
    // Phone reflow: the clipped header row and its cells must be blocks, so they shrink into the
    // 1px sr-only box instead of laying out at table width (member-mobile-reflow gate).
    const headerRow = screen.getByRole('table').querySelector('thead tr');
    expect(headerRow).toHaveClass('block', '[&_th]:block');
    expect(screen.getByRole('table').querySelector('tbody')).toHaveClass('block');
    const row = screen.getByRole('link', { name: 'Car Accident' }).closest('tr');
    expect(row).toHaveClass('grid', 'py-2');
    const phoneLabels = Array.from(row?.querySelectorAll('td:not(:first-child) > span') ?? []);
    expect(phoneLabels).toHaveLength(5);
    expect(
      phoneLabels.every(
        label => label.classList.contains('sr-only') && label.getAttribute('aria-hidden') === 'true'
      )
    ).toBe(true);
    expect(screen.getByText('memberList.resultStatus')).toHaveAttribute('aria-live', 'polite');
  });

  it('renders table headers', async () => {
    mockUseQuery.mockReturnValue({
      data: { claims: mockClaims, totalPages: 1 },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useQuery>);

    render(<MemberClaimsTable viewer={FIXTURE_MEMBER_VIEWER} phases={{}} />);

    const headers = screen.getAllByRole('columnheader');
    expect(headers.map(header => header.textContent)).toEqual([
      'Case',
      'Status',
      'Company',
      'Category',
      'Amount',
      'Created',
    ]);
    expect(headers.every(header => header.getAttribute('scope') === 'col' && header.id)).toBe(true);
    expect(new Set(headers.map(header => header.id)).size).toBe(6);
    for (const row of screen.getByRole('table').querySelectorAll('tbody tr')) {
      expect(Array.from(row.querySelectorAll('td'), cell => cell.headers)).toEqual(
        headers.map(header => header.id)
      );
    }
  });

  it('displays claim data correctly', async () => {
    mockUseQuery.mockReturnValue({
      data: { claims: mockClaims, totalPages: 1 },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useQuery>);

    render(<MemberClaimsTable viewer={FIXTURE_MEMBER_VIEWER} phases={{}} />);

    await waitFor(() => {
      expect(screen.getByText('Flight Delay')).toBeInTheDocument();
      expect(screen.getByText('Lufthansa')).toBeInTheDocument();
    });
  });
});
