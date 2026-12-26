import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import type { LifecycleStage } from '../types';
import { STATS } from './__tests__/admin-claims-page-fixtures';
import { ClaimsLifecycleTabs } from './ClaimsLifecycleTabs';

const state = vi.hoisted(() => ({ push: vi.fn(), query: '' }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(state.query) }));
vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ push: state.push }) }));

const list = () => screen.getByLabelText('case_list.columns.stage');

beforeEach(() => {
  state.push.mockReset();
  state.query = 'status=active&page=3&poolAnchor=x';
});

it('says how many cases stand in each stage and in all', () => {
  render(<ClaimsLifecycleTabs stats={STATS} />);
  const options = within(list()).getAllByRole('option');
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

it('keeps the other filters and starts at the first page', () => {
  render(<ClaimsLifecycleTabs stats={STATS} />);
  fireEvent.change(list(), { target: { value: 'legal' } });
  expect(state.push).toHaveBeenCalledExactlyOnceWith('?status=active&lifecycle=legal');
});

it('shows the current stage and leaves it again', () => {
  state.query = 'lifecycle=legal';
  render(<ClaimsLifecycleTabs stats={STATS} currentStage="legal" />);
  expect(list()).toHaveValue('legal');
  fireEvent.change(list(), { target: { value: 'all' } });
  expect(state.push).toHaveBeenCalledExactlyOnceWith('?');
});

it('shows all stages for an unknown one, as the read does', () => {
  render(<ClaimsLifecycleTabs stats={STATS} currentStage={'__bad__' as LifecycleStage} />);
  expect(list()).toHaveValue('all');
});
