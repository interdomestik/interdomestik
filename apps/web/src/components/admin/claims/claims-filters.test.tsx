import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePathname, useRouter, useSearchParams } from './claims-filters.test-support';
import { SEARCH_COMMIT_DELAY_MS } from '@/hooks/use-responsive-search';
import { ClaimsAddressProvider } from './claims-address';
import { AdminClaimsFilters as Filters } from './claims-filters';

/** On the page the bar stands inside the owner of the address. */
const AdminClaimsFilters = () => (
  <ClaimsAddressProvider>
    <Filters />
  </ClaimsAddressProvider>
);

describe('AdminClaimsFilters', () => {
  const mockRouter = { replace: vi.fn() };
  // Helper to create mocked params
  const createMockParams = (qs = '') =>
    new URLSearchParams(qs) as unknown as ReturnType<typeof useSearchParams>;
  // Automatic search is coalesced: the navigation lands on the trailing edge.
  const flushSearchCommit = () =>
    act(() => {
      vi.advanceTimersByTime(SEARCH_COMMIT_DELAY_MS);
    });

  const choose = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.mocked(useRouter).mockReturnValue(mockRouter as unknown as ReturnType<typeof useRouter>);
    vi.mocked(usePathname).mockReturnValue('/admin/claims');
    vi.mocked(useSearchParams).mockReturnValue(createMockParams());
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('renders search input', () => {
    render(<AdminClaimsFilters />);
    expect(screen.getByPlaceholderText('Search...')).toBeInTheDocument();
  });

  it('renders V2 business group tabs', () => {
    render(<AdminClaimsFilters />);

    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Draft')).toBeInTheDocument();
    expect(screen.getByText('Closed')).toBeInTheDocument();
    expect(screen.getAllByText('All').length).toBeGreaterThan(0);
  });

  it('renders diaspora filter controls and updates the url when selected', () => {
    render(<AdminClaimsFilters />);

    choose('Origin', 'diaspora');

    expect(mockRouter.replace).toHaveBeenCalledWith(expect.stringContaining('diaspora=diaspora'), {
      scroll: false,
    });
  });

  it('offers only All and Unassigned in the assignment filter', () => {
    render(<AdminClaimsFilters />);

    const options = within(screen.getByLabelText('Assignment')).getAllByRole('option');
    expect(options.map(option => option.textContent)).toEqual(['All assignments', 'Unassigned']);
    expect(screen.getByLabelText('Assignment')).toHaveValue('all');
  });

  it.each(['me', '__bad__'])('shows All as chosen for assigned=%s', value => {
    vi.mocked(useSearchParams).mockReturnValue(createMockParams(`assigned=${value}`));
    render(<AdminClaimsFilters />);

    expect(screen.getByLabelText('Assignment')).toHaveValue('all');
  });

  it('clears the assignment filter and resets the page when choosing All', () => {
    vi.mocked(useSearchParams).mockReturnValue(createMockParams('assigned=unassigned&page=2'));
    render(<AdminClaimsFilters />);

    expect(screen.getByLabelText('Assignment')).toHaveValue('unassigned');
    choose('Assignment', 'all');

    expect(mockRouter.replace).toHaveBeenCalledWith('/admin/claims?view=list', { scroll: false });
  });

  it('removes status param when clicking All', () => {
    vi.mocked(useSearchParams).mockReturnValue(createMockParams('status=active'));
    render(<AdminClaimsFilters />);

    const statusAllTab = screen.getByTestId('claims-tab-all');
    expect(statusAllTab).toHaveAttribute('href', '?view=list');
  });

  it('updates url on search', () => {
    render(<AdminClaimsFilters />);

    const input = screen.getByPlaceholderText('Search...');
    fireEvent.change(input, { target: { value: 'query' } });
    flushSearchCommit();

    expect(mockRouter.replace).toHaveBeenCalledWith(expect.stringContaining('search=query'), {
      scroll: false,
    });
  });

  it('shows deterministic pending feedback when search updates the url', () => {
    render(<AdminClaimsFilters />);

    const input = screen.getByPlaceholderText('Search...');
    fireEvent.change(input, { target: { value: 'query' } });

    expect(screen.getByTestId('admin-claims-filter-region')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('admin-claims-pending')).toHaveTextContent('Updating search...');
    expect(input).toHaveValue('query');
  });

  it('commits only the latest search query once per burst', () => {
    render(<AdminClaimsFilters />);

    const input = screen.getByPlaceholderText('Search...');
    fireEvent.change(input, { target: { value: 'q' } });
    fireEvent.change(input, { target: { value: 'query' } });
    flushSearchCommit();

    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/admin/claims?search=query&view=list', {
      scroll: false,
    });
    expect(input).toHaveValue('query');
  });

  it('does not show pending feedback when search would keep the same url', () => {
    vi.mocked(useSearchParams).mockReturnValue(createMockParams('search=query&view=list'));
    render(<AdminClaimsFilters />);

    const input = screen.getByPlaceholderText('Search...');
    fireEvent.change(input, { target: { value: 'query' } });
    flushSearchCommit();

    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(screen.queryByTestId('admin-claims-pending')).not.toBeInTheDocument();
    expect(screen.getByTestId('admin-claims-filter-region')).toHaveAttribute('aria-busy', 'false');
  });

  it('routes status tabs through the pending contract and keeps the active tab inert', () => {
    vi.mocked(useSearchParams).mockReturnValue(createMockParams('status=active'));
    render(<AdminClaimsFilters />);

    fireEvent.click(screen.getByTestId('claims-tab-active'));
    expect(mockRouter.replace).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('claims-tab-draft'));
    expect(mockRouter.replace).toHaveBeenCalledWith('/admin/claims?status=draft&view=list', {
      scroll: false,
    });
    expect(screen.getByTestId('admin-claims-pending')).toHaveTextContent('Updating filters...');
  });

  it('blocks overlapping filter navigation while a filter update is pending', () => {
    render(<AdminClaimsFilters />);

    choose('Assignment', 'unassigned');
    choose('Origin', 'diaspora');

    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith('/admin/claims?assigned=unassigned&view=list', {
      scroll: false,
    });
    // The list shows the choice that is on its way, not the one that was refused.
    expect(screen.getByLabelText('Assignment')).toHaveValue('unassigned');
    expect(screen.getByLabelText('Origin')).toHaveValue('all');
  });

  it('makes search inert while a filter update is pending', () => {
    render(<AdminClaimsFilters />);

    choose('Assignment', 'unassigned');

    expect(screen.getByPlaceholderText('Search...')).toBeDisabled();
  });

  it('says on the one phone button which filters are on, the stage included', () => {
    vi.mocked(useSearchParams).mockReturnValue(
      createMockParams('assigned=unassigned&diaspora=diaspora&lifecycle=legal')
    );
    render(<AdminClaimsFilters />);

    const toggle = screen.getByRole('button', {
      name: 'Filters: Unassigned + Diaspora / Green Card + Legal',
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it.each(['', 'lifecycle=__bad__', 'lifecycle=constructor'])(
    'names no filter on the phone button for "%s"',
    query => {
      vi.mocked(useSearchParams).mockReturnValue(createMockParams(query));
      render(<AdminClaimsFilters />);
      expect(screen.getByTestId('claims-filters-toggle')).toHaveTextContent(/^Filters$/);
    }
  );

  it('marks the current status tab', () => {
    vi.mocked(useSearchParams).mockReturnValue(createMockParams('status=draft'));
    render(<AdminClaimsFilters />);

    const tabs = within(screen.getByRole('navigation', { name: 'Status' }));
    expect(tabs.getByText('Draft')).toHaveAttribute('aria-current', 'true');
    expect(tabs.getByText('Active')).not.toHaveAttribute('aria-current');
  });
});
