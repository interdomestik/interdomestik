import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps, PropsWithChildren } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { OpsFiltersBar } from './OpsFiltersBar';
import { OPS_TEST_IDS } from './testids';

vi.mock('@interdomestik/ui', () => ({
  Button: ({
    children,
    asChild: _asChild,
    ...props
  }: PropsWithChildren<ComponentProps<'button'> & { asChild?: boolean }>) => (
    <button {...props}>{children}</button>
  ),
  Input: (props: ComponentProps<'input'>) => <input {...props} />,
}));

describe('OpsFiltersBar', () => {
  const tabs = [
    { id: 'all', label: 'All' },
    { id: 'active', label: 'Active' },
  ];

  it('keeps the active non-link tab inert', () => {
    const onTabChange = vi.fn();

    render(
      <OpsFiltersBar
        tabs={tabs}
        activeTab="all"
        onTabChange={onTabChange}
        searchQuery=""
        onSearchChange={vi.fn()}
        searchPlaceholder="Search..."
      />
    );

    const allTab = screen.getByTestId('ops-tab-all');
    expect(allTab).toBeDisabled();

    fireEvent.click(allTab);
    expect(onTabChange).not.toHaveBeenCalled();
  });

  it('keeps inactive non-link tabs clickable when not pending', () => {
    const onTabChange = vi.fn();

    render(
      <OpsFiltersBar
        tabs={tabs}
        activeTab="all"
        onTabChange={onTabChange}
        searchQuery=""
        onSearchChange={vi.fn()}
        searchPlaceholder="Search..."
      />
    );

    fireEvent.click(screen.getByTestId('ops-tab-active'));
    expect(onTabChange).toHaveBeenCalledWith('active');
  });

  it('renders the structural wrapping contract for tabs, search, and actions', () => {
    render(
      <OpsFiltersBar
        tabs={tabs}
        activeTab="all"
        onTabChange={vi.fn()}
        searchQuery=""
        onSearchChange={vi.fn()}
        searchPlaceholder="Search..."
        rightActions={<div data-testid="right-actions">Actions</div>}
      />
    );

    expect(screen.getByTestId(OPS_TEST_IDS.FILTERS.TABS)).toHaveClass('flex-wrap');
    expect(screen.getByTestId(OPS_TEST_IDS.FILTERS.TABS)).toHaveClass('w-full');
    expect(screen.getByTestId(OPS_TEST_IDS.FILTERS.ACTIONS)).toHaveClass('flex-wrap');
    expect(screen.getByTestId(OPS_TEST_IDS.FILTERS.ACTIONS)).toHaveClass('w-full');
    expect(screen.getByTestId(OPS_TEST_IDS.FILTERS.SEARCH_GROUP)).toHaveClass('min-w-0');
  });

  it('keeps active link tabs inert without removing their href', () => {
    const onTabChange = vi.fn();

    render(
      <OpsFiltersBar
        tabs={[
          { id: 'all', label: 'All', href: '/ops?tab=all' },
          { id: 'active', label: 'Active', href: '/ops?tab=active' },
        ]}
        activeTab="all"
        onTabChange={onTabChange}
        searchQuery=""
        onSearchChange={vi.fn()}
        searchPlaceholder="Search..."
      />
    );

    const activeTab = screen.getByTestId('ops-tab-all');
    expect(activeTab).toHaveAttribute('href', '/ops?tab=all');
    expect(activeTab).toHaveAttribute('aria-disabled', 'true');
    expect(activeTab).toHaveAttribute('tabindex', '-1');

    fireEvent.click(activeTab);
    expect(onTabChange).not.toHaveBeenCalled();
  });

  it('keeps pending link tabs inert without removing their href', () => {
    const onTabChange = vi.fn();

    render(
      <OpsFiltersBar
        tabs={[
          { id: 'all', label: 'All', href: '/ops?tab=all' },
          { id: 'active', label: 'Active', href: '/ops?tab=active' },
        ]}
        activeTab="all"
        onTabChange={onTabChange}
        searchQuery=""
        onSearchChange={vi.fn()}
        searchPlaceholder="Search..."
        isPending
      />
    );

    const inactivePendingTab = screen.getByTestId('ops-tab-active');
    expect(inactivePendingTab).toHaveAttribute('href', '/ops?tab=active');
    expect(inactivePendingTab).toHaveAttribute('aria-disabled', 'true');
    expect(inactivePendingTab).toHaveAttribute('tabindex', '-1');

    fireEvent.click(inactivePendingTab);
    expect(onTabChange).not.toHaveBeenCalled();
  });

  it('keeps the default search label visible with a filled query', () => {
    render(
      <OpsFiltersBar
        tabs={tabs}
        activeTab="all"
        onTabChange={vi.fn()}
        searchQuery="Pristina"
        onSearchChange={vi.fn()}
        searchPlaceholder="Search branches..."
      />
    );

    expect(screen.getByRole('searchbox', { name: 'search' })).toHaveValue('Pristina');
    expect(screen.getByText('search', { selector: 'label' })).toBeVisible();
  });

  it('shows a persistent visible label that names the search when one is given', () => {
    render(
      <OpsFiltersBar
        tabs={tabs}
        activeTab="all"
        onTabChange={vi.fn()}
        searchQuery=""
        onSearchChange={vi.fn()}
        searchPlaceholder="Search branches..."
        searchLabel="Search branches"
      />
    );

    const search = screen.getByRole('searchbox', { name: 'Search branches' });
    expect(search).not.toHaveAttribute('aria-label');
    expect(screen.getByText('Search branches')).toBeVisible();
  });

  it('keeps the default tab buttons without aria-pressed when no tab appearance is given', () => {
    render(
      <OpsFiltersBar
        tabs={tabs}
        activeTab="all"
        onTabChange={vi.fn()}
        searchQuery=""
        onSearchChange={vi.fn()}
        searchPlaceholder="Search"
      />
    );

    expect(screen.getByRole('button', { name: 'All' })).not.toHaveAttribute('aria-pressed');
  });

  it('applies the tab appearance and exposes the selection when one is given', () => {
    render(
      <OpsFiltersBar
        tabs={tabs}
        activeTab="all"
        onTabChange={vi.fn()}
        searchQuery=""
        onSearchChange={vi.fn()}
        searchPlaceholder="Search"
        tabClassName="tab"
        activeTabClassName="tab-active"
      />
    );

    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'All' })).toHaveClass('tab', 'tab-active');
    expect(screen.getByRole('button', { name: 'Active' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Active' })).not.toHaveClass('tab-active');
  });

  it('gives the bare toolbar search a 44/48 px target and 16 px text on phones', () => {
    render(
      <OpsFiltersBar
        tabs={tabs}
        activeTab="all"
        onTabChange={vi.fn()}
        searchQuery=""
        onSearchChange={vi.fn()}
        searchPlaceholder="Search"
        appearance="bare"
      />
    );

    expect(screen.getByRole('searchbox')).toHaveClass('min-h-11', 'text-base');
    expect(screen.getByTestId(OPS_TEST_IDS.FILTERS.BAR)).not.toHaveClass('border');
  });
});
