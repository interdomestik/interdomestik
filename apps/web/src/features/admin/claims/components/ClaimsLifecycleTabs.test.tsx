import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AdminClaimsFilters } from '@/components/admin/claims/claims-filters';
import { OfficeFilterNavigation } from '@/components/admin/office-filter-navigation';
import { PENDING_FEEDBACK_TIMEOUT_MS } from '@/hooks/responsive-search-policy';

import type { LifecycleStage } from '../types';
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
const page = (currentStage?: LifecycleStage) => (
  <OfficeFilterNavigation>
    <AdminClaimsFilters />
    <ClaimsLifecycleTabs stats={STATS} currentStage={currentStage} />
  </OfficeFilterNavigation>
);

beforeEach(() => {
  vi.useFakeTimers();
  state.push.mockReset();
  state.replace.mockReset();
  state.query = 'status=active&page=3&poolAnchor=x';
});
afterEach(() => {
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
  render(page('legal'));
  expect(stage()).toHaveValue('legal');
  choose(stage(), 'all');
  expect(state.push).toHaveBeenCalledExactlyOnceWith('/sq/admin/claims?view=list');
});

it('waits while another filter is on its way, so that neither choice is lost', () => {
  render(page());
  choose(assignment(), 'unassigned');
  choose(stage(), 'legal');
  expect(state.replace).toHaveBeenCalledTimes(1);
  expect(state.push).not.toHaveBeenCalled();
  expect(stage()).toHaveValue('all');
});

it('holds the other filters while the stage is on its way', () => {
  render(page());
  choose(stage(), 'legal');
  choose(assignment(), 'unassigned');
  expect(state.push).toHaveBeenCalledTimes(1);
  expect(state.replace).not.toHaveBeenCalled();
});

it('does not let a waiting search and the stage overwrite each other', () => {
  render(page());
  fireEvent.change(search(), { target: { value: 'ana' } });
  choose(stage(), 'legal');
  act(() => {
    vi.runAllTimers();
  });
  expect(state.push).not.toHaveBeenCalled();
  expect(state.replace).toHaveBeenCalledExactlyOnceWith(
    '/sq/admin/claims?status=active&poolAnchor=x&search=ana&view=list',
    { scroll: false }
  );
});

it('falls back to the current stage when the answer never comes, and takes the next choice', () => {
  render(page());
  choose(stage(), 'legal');
  expect(stage()).toHaveValue('legal');
  act(() => {
    vi.advanceTimersByTime(PENDING_FEEDBACK_TIMEOUT_MS);
  });
  expect(stage()).toHaveValue('all');
  choose(stage(), 'completed');
  expect(stage()).toHaveValue('completed');
  expect(state.push).toHaveBeenLastCalledWith(
    '/sq/admin/claims?status=active&lifecycle=completed&view=list'
  );
});

it('shows what the address says once it changes, also when the choice did not arrive', () => {
  const view = render(page());
  choose(stage(), 'legal');
  state.query = 'status=draft';
  view.rerender(page());
  expect(stage()).toHaveValue('all');
});

it('shows all stages for an unknown one, as the read does', () => {
  render(page('__bad__' as LifecycleStage));
  expect(stage()).toHaveValue('all');
});
