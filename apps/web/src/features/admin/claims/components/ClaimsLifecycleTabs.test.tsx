import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ClaimsAddressProvider } from '@/components/admin/claims/claims-address';
import { AdminClaimsFilters } from '@/components/admin/claims/claims-filters';
import {
  PENDING_FEEDBACK_TIMEOUT_MS,
  SEARCH_COMMIT_DELAY_MS,
} from '@/hooks/responsive-search-policy';

import { STATS } from './__tests__/admin-claims-page-fixtures';
import { ClaimsLifecycleTabs } from './ClaimsLifecycleTabs';

const state = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), query: '' }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(state.query),
  usePathname: () => '/sq/admin/claims',
  useRouter: () => ({ push: state.push, replace: state.replace }),
}));

const stage = () => screen.getByLabelText('case_list.columns.stage');
const assignment = () => screen.getByLabelText('filters.assignment_label');
const search = () => screen.getByLabelText('case_list.search');
const choose = (list: HTMLElement, value: string) => fireEvent.change(list, { target: { value } });

/** As on the page: the bar and the stage beside each other under one owner of the address. */
const page = () => (
  <ClaimsAddressProvider>
    <AdminClaimsFilters />
    <ClaimsLifecycleTabs stats={STATS} />
  </ClaimsAddressProvider>
);

beforeEach(() => {
  vi.useFakeTimers();
  state.push.mockReset();
  state.replace.mockReset();
  state.query = 'status=active&page=3&poolAnchor=x';
});
afterEach(() => {
  window.history.replaceState(null, '', '/');
  vi.useRealTimers();
});

it('says how many cases stand in each stage and in all', () => {
  render(page());
  const options = within(stage()).getAllByRole('option');
  expect(options.map(option => option.textContent)).toEqual([
    'case_list.all_stages (3)',
    'lifecycle_tabs.intake (2)',
    'lifecycle_tabs.verification (1)',
    'lifecycle_tabs.processing (0)',
    'lifecycle_tabs.negotiation (0)',
    'lifecycle_tabs.legal (0)',
    'lifecycle_tabs.completed (0)',
  ]);
});

it('keeps the other filters, starts at the first page and is a step in the history', () => {
  render(page());
  choose(stage(), 'legal');
  expect(state.push).toHaveBeenCalledExactlyOnceWith(
    '/sq/admin/claims?status=active&lifecycle=legal&view=list'
  );
  expect(state.replace).not.toHaveBeenCalled();
  expect(stage()).toHaveValue('legal');
});

it('leaves the stage again', () => {
  state.query = 'lifecycle=legal';
  render(page());
  expect(stage()).toHaveValue('legal');
  choose(stage(), 'all');
  expect(state.push).toHaveBeenCalledExactlyOnceWith('/sq/admin/claims?view=list');
});

it('shows all stages for an unknown one, as the read does', () => {
  state.query = 'lifecycle=__bad__';
  render(page());
  expect(stage()).toHaveValue('all');
});

const hrefTo = (query: string) => (query ? `/sq/admin/claims?${query}` : '/sq/admin/claims');

/**
 * What a person does, one after the other, and what must be shown after each step: the address, or
 * the choice of the one navigation that is pending. `arrives` answers the last navigation asked for.
 */
type Step = readonly [does: string, stage: string, assignment: string, search?: string];

const SEQUENCES: Record<string, readonly Step[]> = {
  'a choice arrives': [
    ['stage legal', 'legal', 'all'],
    ['arrives', 'legal', 'all'],
    ['stage all', 'all', 'all'],
    ['arrives', 'all', 'all'],
  ],
  'a second choice before the first one settles is refused': [
    ['assignment unassigned', 'all', 'unassigned'],
    ['stage legal', 'all', 'unassigned'],
    ['arrives', 'all', 'unassigned'],
    ['stage legal', 'legal', 'unassigned'],
    ['assignment all', 'legal', 'unassigned'],
    ['arrives', 'legal', 'unassigned'],
  ],
  'a choice that never arrives is given up': [
    ['stage legal', 'legal', 'all'],
    ['timeout', 'all', 'all'],
    ['stage completed', 'completed', 'all'],
    ['arrives', 'completed', 'all'],
  ],
  'Back during a choice': [
    ['assignment unassigned', 'all', 'unassigned'],
    ['arrives', 'all', 'unassigned'],
    ['stage legal', 'legal', 'unassigned'],
    // The browser has gone back, the page has not answered yet: the choice is no longer the next one.
    ['popstate', 'all', 'unassigned'],
    ['back', 'all', 'all'],
  ],
  'an old choice does not come back with a page link (admin-list-3)': [
    ['stage legal', 'legal', 'all'],
    ['arrives', 'legal', 'all'],
    ['back', 'all', 'all'],
    ['type ana', 'all', 'all', 'ana'],
    ['link page=2', 'all', 'all'],
    ['arrives', 'all', 'all', ''],
  ],
  'nor after a timeout': [
    ['stage legal', 'legal', 'all'],
    ['timeout', 'all', 'all'],
    ['type ana', 'all', 'all', 'ana'],
    ['link page=2', 'all', 'all'],
  ],
  'nor with a later search': [
    ['stage legal', 'legal', 'all'],
    ['arrives', 'legal', 'all'],
    ['back', 'all', 'all'],
    ['type ana', 'all', 'all', 'ana'],
    ['pause', 'all', 'all', 'ana'],
    ['arrives', 'all', 'all', 'ana'],
  ],
  'a page link replaces a choice that is on its way': [
    ['stage legal', 'legal', 'all'],
    ['link page=2', 'all', 'all'],
    ['arrives', 'all', 'all'],
  ],
  'the filters are cleared during a choice': [
    ['assignment unassigned', 'all', 'unassigned'],
    ['arrives', 'all', 'unassigned'],
    ['stage legal', 'legal', 'unassigned'],
    ['link ', 'all', 'unassigned'],
    ['arrives', 'all', 'all'],
  ],
  'a waiting search is not overwritten by a stage': [
    ['type ana', 'all', 'all', 'ana'],
    ['stage legal', 'all', 'all', 'ana'],
    ['pause', 'all', 'all', 'ana'],
    ['arrives', 'all', 'all', 'ana'],
    ['stage legal', 'legal', 'all', 'ana'],
    ['arrives', 'legal', 'all', 'ana'],
  ],
};

it.each(Object.entries(SEQUENCES))('%s', (_name, steps) => {
  state.query = '';
  const withLinks = (link: string) => (
    <>
      {page()}
      <a href={hrefTo(link)} onClick={event => event.preventDefault()}>
        link
      </a>
    </>
  );
  window.history.replaceState(null, '', '/sq/admin/claims');
  const view = render(withLinks(''));
  let asked = '';
  const take = (router: typeof state.push) => {
    router.mock.calls.splice(0).forEach(([href]: string[]) => {
      asked = href.split('?')[1] ?? '';
    });
  };
  const go = (query: string) => {
    state.query = query;
    window.history.replaceState(null, '', hrefTo(query));
    view.rerender(withLinks(''));
  };
  const perform = (does: string) => {
    const [verb, value = ''] = does.split(' ');
    if (verb === 'stage') choose(stage(), value);
    if (verb === 'assignment') choose(assignment(), value);
    if (verb === 'type') fireEvent.change(search(), { target: { value } });
    if (verb === 'pause') act(() => void vi.advanceTimersByTime(SEARCH_COMMIT_DELAY_MS));
    if (verb === 'timeout') act(() => void vi.advanceTimersByTime(PENDING_FEEDBACK_TIMEOUT_MS));
    if (verb === 'link') {
      view.rerender(withLinks(value));
      fireEvent.click(screen.getByText('link'));
      asked = value;
    }
    take(state.push);
    take(state.replace);
    if (verb === 'popstate') {
      window.history.replaceState(null, '', hrefTo(''));
      fireEvent.popState(window);
    }
    if (verb === 'arrives') go(asked);
    // Every sequence that goes back returns to the list as it was opened.
    if (verb === 'back') go('');
  };

  steps.forEach(([does, shownStage, shownAssignment, shownSearch], index) => {
    perform(does);
    const at = `step ${index + 1}: ${does}`;
    expect((stage() as HTMLSelectElement).value, at).toBe(shownStage);
    expect((assignment() as HTMLSelectElement).value, at).toBe(shownAssignment);
    if (shownSearch !== undefined) {
      expect((search() as HTMLInputElement).value, at).toBe(shownSearch);
    }
  });
});
