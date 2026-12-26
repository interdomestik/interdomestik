import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StaffClaimsControls } from './staff-claims-controls';
import {
  choose,
  clickLink,
  completeNavigation,
  hiddenFieldValues,
  interact,
  isBusy,
  list,
  renderRoutedControls,
  resetNavigationHarness,
  routerPush as routerPushMock,
  typeSearch,
} from './staff-claims-controls.fixtures';

vi.mock('@/i18n/routing', () => import('./staff-claims-controls.fixtures'));

function renderControls(href?: string) {
  return renderRoutedControls(props => <StaffClaimsControls {...props} />, href);
}

describe('StaffClaimsControls', () => {
  beforeEach(() => {
    resetNavigationHarness();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lets search controls wrap while keeping their touch targets', () => {
    renderControls();
    const submit = screen.getByTestId('staff-claims-search-submit');
    expect(submit).toHaveClass('min-h-11', 'min-w-11', '[overflow-wrap:anywhere]');
    expect(screen.getByRole('link', { name: 'Clear' })).toHaveClass('min-h-11', 'min-w-11');
    expect(submit.parentElement).toHaveClass('flex-wrap');
    expect(
      screen.getByTestId('staff-claims-search-input').closest('[data-slot=filter-search]')
        ?.parentElement
    ).toHaveClass('flex-col', 'md:flex-row');
  });

  it('keeps the three lists behind the one button on narrow screens', () => {
    renderControls();
    const toggle = screen.getByRole('button', {
      name: 'Filters: Unassigned + Verification + Diaspora / Green Card',
    });
    const group = list('status').closest('[data-slot=filter-group]');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', group?.id);
    expect(group).not.toHaveAttribute('data-open');

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(group).toHaveAttribute('data-open');
  });

  it('binds the visible search label to the search input', () => {
    renderControls();

    const label = screen.getByText('Search claims', { selector: 'label' });
    const input = screen.getByTestId('staff-claims-search-input');
    expect(label).toBeVisible();
    expect(label).toHaveAttribute('for', input.id);
    expect(screen.getByLabelText('Search claims')).toBe(input);
  });

  it('names all three lists from their text and shows what the address says', () => {
    renderControls();

    for (const [group, label, value] of [
      ['assignment', 'Assignment filter', 'unassigned'],
      ['status', 'Status filter', 'verification'],
      ['diaspora', 'Origin filter', 'diaspora'],
    ]) {
      expect(screen.getByRole('combobox', { name: label })).toBe(list(group));
      expect(list(group)).toHaveValue(value);
      expect(list(group)).toHaveAttribute('data-active');
      expect(list(group)).toBeEnabled();
    }
  });

  it('moves focus to the search input when Clear search is activated', async () => {
    renderControls();
    const clearSearch = screen.getByRole('link', { name: 'Clear' });
    const input = screen.getByTestId('staff-claims-search-input');
    clearSearch.focus();
    expect(clearSearch).toHaveFocus();

    await clickLink(clearSearch);

    expect(input).toHaveFocus();
    await completeNavigation(
      '/staff/claims?assigned=unassigned&status=verification&diaspora=diaspora'
    );
    expect(clearSearch).not.toBeInTheDocument();
    expect(input).toHaveFocus();
  });

  it('empties a typed search when Clear search commits', async () => {
    renderControls();
    const input = screen.getByTestId('staff-claims-search-input');
    typeSearch('Acme edited');

    await clickLink(screen.getByRole('link', { name: 'Clear' }));
    await completeNavigation(
      '/staff/claims?assigned=unassigned&status=verification&diaspora=diaspora'
    );

    expect(input).toHaveValue('');
  });

  it('submits trimmed search while preserving active staff claim filters', async () => {
    renderControls();

    fireEvent.change(screen.getByTestId('staff-claims-search-input'), {
      target: { value: '  Claim 42  ' },
    });
    await interact(() => fireEvent.submit(screen.getByTestId('staff-claims-search-form')));

    expect(routerPushMock).toHaveBeenCalledWith(
      '/staff/claims?assigned=unassigned&status=verification&diaspora=diaspora&search=Claim+42'
    );
    expect(screen.getByTestId('staff-claims-pending')).toHaveTextContent('Searching claims...');
    expect(screen.getByTestId('staff-claims-search-submit')).toBeDisabled();
  });

  it('omits blank search without dropping other active filters', async () => {
    // Starts from a searched route: blank over an already blank query is a no-op.
    renderControls();

    fireEvent.change(screen.getByTestId('staff-claims-search-input'), {
      target: { value: '   ' },
    });
    await interact(() => fireEvent.submit(screen.getByTestId('staff-claims-search-form')));

    expect(routerPushMock).toHaveBeenCalledWith(
      '/staff/claims?assigned=unassigned&status=verification&diaspora=diaspora'
    );
  });

  it('navigates a chosen filter through the client pending contract', async () => {
    renderControls();

    await choose('status', 'all');

    expect(routerPushMock).toHaveBeenCalledWith(
      '/staff/claims?assigned=unassigned&diaspora=diaspora&search=Acme'
    );
    const filters = screen.getByTestId('staff-claims-filters');
    const pending = within(filters).getByRole('status');
    expect(filters).toHaveAttribute('aria-busy', 'true');
    expect(pending).toBe(screen.getByTestId('staff-claims-pending'));
    expect(pending).toHaveTextContent('Updating filters...');
    expect(list('assignment')).toHaveAttribute('aria-disabled', 'true');
  });

  it('starts nothing for the value already shown to avoid redundant pending states', async () => {
    renderControls();

    await choose('status', 'verification');

    expect(routerPushMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId('staff-claims-pending')).not.toBeInTheDocument();
  });

  it('blocks overlapping primary navigations while a filter transition is pending', async () => {
    renderControls();

    await choose('status', 'all');
    await choose('assignment', 'all');

    expect(routerPushMock).toHaveBeenCalledTimes(1);
    expect(routerPushMock).toHaveBeenCalledWith(
      '/staff/claims?assigned=unassigned&diaspora=diaspora&search=Acme'
    );
  });

  it('keeps typing local until the explicit submit', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    renderControls();

    for (const value of ['C', 'Cl', 'Claim', 'Claim 42']) {
      typeSearch(value);
    }
    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });

    expect(routerPushMock).not.toHaveBeenCalled();
    expect(isBusy()).toBe(false);
    expect(screen.getByTestId('staff-claims-search-input')).toHaveValue('Claim 42');
  });

  it('preserves the other filter groups across clear and filter navigations', async () => {
    renderControls();

    await clickLink(screen.getByRole('link', { name: 'Clear' }));
    const cleared = '/staff/claims?assigned=unassigned&status=verification&diaspora=diaspora';
    expect(routerPushMock).toHaveBeenLastCalledWith(cleared);
    expect(screen.getByTestId('staff-claims-pending')).toHaveTextContent('Updating filters...');
    await completeNavigation(cleared);

    expect(screen.queryByRole('link', { name: 'Clear' })).not.toBeInTheDocument();
    expect(hiddenFieldValues()).toEqual({
      assigned: 'unassigned',
      diaspora: 'diaspora',
      status: 'verification',
    });

    const steps = [
      ['assignment', '/staff/claims?status=verification&diaspora=diaspora'],
      ['diaspora', '/staff/claims?status=verification'],
      ['status', '/staff/claims'],
    ] as const;
    for (const [group, href] of steps) {
      await choose(group, 'all');
      expect(routerPushMock).toHaveBeenLastCalledWith(href);
      await completeNavigation(href);
    }

    expect(routerPushMock).toHaveBeenCalledTimes(4);
    expect(hiddenFieldValues()).toEqual({});
    expect(isBusy()).toBe(false);
  });

  it('leaves modified and non-primary anchor activations to the browser', async () => {
    renderControls();
    const clearSearch = screen.getByRole('link', { name: 'Clear' });
    const nativeActivations: MouseEventInit[] = [
      { metaKey: true },
      { ctrlKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
    ];

    for (const init of nativeActivations) {
      expect(await clickLink(clearSearch, init)).toBe(true);
    }

    expect(routerPushMock).not.toHaveBeenCalled();
    expect(isBusy()).toBe(false);
    expect(screen.queryByTestId('staff-claims-pending')).not.toBeInTheDocument();
  });
});
