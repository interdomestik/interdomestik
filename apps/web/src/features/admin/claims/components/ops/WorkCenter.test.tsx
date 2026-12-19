import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ClaimOperationalRow } from '../../types';

const nav = vi.hoisted(() => ({
  locale: 'sq',
  search: '',
}));

vi.mock('next-intl', () => ({
  useLocale: () => nav.locale,
  useTranslations: (namespace: string) => (key: string) => `${namespace}:${key}`,
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock('./CompactOperationalCard', () => ({
  CompactOperationalCard: ({ claim }: { claim: { id: string } }) => (
    <div data-testid={`card-${claim.id}`} />
  ),
}));

import { WorkCenter } from './WorkCenter';

const ANCHOR = '2026-12-01T00:00:00.000Z|claim-9';
const FILTERED_QUEUE = new URLSearchParams({
  view: 'ops',
  lifecycle: 'submitted',
  branch: 'branch-1',
  assignee: 'me',
  priority: 'urgent',
  poolAnchor: ANCHOR,
}).toString();

const rows = [{ id: 'claim-1' }] as unknown as ClaimOperationalRow[];

function parse(href: string | null) {
  expect(href).not.toBeNull();
  return new URL(href as string, 'http://staging.invalid');
}

function expectFiltersKept(url: URL) {
  expect(url.searchParams.get('view')).toBe('ops');
  expect(url.searchParams.get('lifecycle')).toBe('submitted');
  expect(url.searchParams.get('branch')).toBe('branch-1');
  expect(url.searchParams.get('assignee')).toBe('me');
  expect(url.searchParams.get('priority')).toBe('urgent');
  expect(url.searchParams.get('poolAnchor')).toBe(ANCHOR);
}

describe('WorkCenter paging links', () => {
  beforeEach(() => {
    nav.locale = 'sq';
    nav.search = '';
  });

  it('shows only the existing next link on the first page', () => {
    nav.search = 'view=ops';
    render(<WorkCenter claims={rows} hasMore currentPage={0} />);

    expect(screen.queryByTestId('previous-page-button')).toBeNull();
    const next = parse(screen.getByTestId('load-more-button').getAttribute('href'));
    expect(next.pathname).toBe('/sq/admin/claims');
    expect(next.searchParams.get('view')).toBe('ops');
    expect(next.searchParams.get('page')).toBe('1');
  });

  it('renders no paging wrapper when there is neither a previous nor a next page', () => {
    nav.search = 'view=ops';
    render(<WorkCenter claims={rows} hasMore={false} currentPage={0} />);

    expect(screen.queryByTestId('previous-page-button')).toBeNull();
    expect(screen.queryByTestId('load-more-button')).toBeNull();
    expect(screen.getByTestId('work-center').querySelectorAll('a')).toHaveLength(0);
  });

  it('returns from page 1 to the first page, keeping filters and the pool anchor', () => {
    nav.search = `${FILTERED_QUEUE}&page=1`;
    render(<WorkCenter claims={rows} hasMore currentPage={1} />);

    const previousLink = screen.getByRole('link', { name: 'common:previous' });
    expect(previousLink).toBe(screen.getByTestId('previous-page-button'));
    expect(previousLink.tagName).toBe('A');

    const previous = parse(previousLink.getAttribute('href'));
    expect(previous.pathname).toBe('/sq/admin/claims');
    expect(previous.searchParams.has('page')).toBe(false);
    expectFiltersKept(previous);

    const next = parse(screen.getByTestId('load-more-button').getAttribute('href'));
    expect(next.searchParams.get('page')).toBe('2');
    expectFiltersKept(next);
  });

  it('drops a search the Ops route ignores from the previous and next links', () => {
    nav.search = 'view=ops&page=2&search=Zqxw7';
    render(<WorkCenter claims={rows} hasMore currentPage={2} />);

    const previous = parse(screen.getByTestId('previous-page-button').getAttribute('href'));
    const next = parse(screen.getByTestId('load-more-button').getAttribute('href'));

    expect(previous.searchParams.has('search')).toBe(false);
    expect(previous.searchParams.get('page')).toBe('1');
    expect(next.searchParams.has('search')).toBe(false);
    expect(next.searchParams.get('page')).toBe('3');
  });

  it('steps back one page from an intermediate page and keeps the next link', () => {
    nav.search = `${FILTERED_QUEUE}&page=2`;
    render(<WorkCenter claims={rows} hasMore currentPage={2} />);

    const previous = parse(screen.getByTestId('previous-page-button').getAttribute('href'));
    expect(previous.searchParams.get('page')).toBe('1');
    expectFiltersKept(previous);

    const next = parse(screen.getByTestId('load-more-button').getAttribute('href'));
    expect(next.searchParams.get('page')).toBe('3');
  });

  it('offers only the previous link on the final page', () => {
    nav.search = `${FILTERED_QUEUE}&page=3`;
    render(<WorkCenter claims={rows} hasMore={false} currentPage={3} />);

    expect(screen.queryByTestId('load-more-button')).toBeNull();
    const previous = parse(screen.getByTestId('previous-page-button').getAttribute('href'));
    expect(previous.searchParams.get('page')).toBe('2');
    expectFiltersKept(previous);
  });

  it('offers a way back from a later page that came back empty', () => {
    nav.search = `${FILTERED_QUEUE}&page=5`;
    render(<WorkCenter claims={[]} hasMore={false} currentPage={5} />);

    expect(screen.getByText('admin.claims_page.ops_center:prioritized_list.empty')).toBeTruthy();
    expect(screen.queryByTestId('load-more-button')).toBeNull();
    const previous = parse(screen.getByTestId('previous-page-button').getAttribute('href'));
    expect(previous.searchParams.get('page')).toBe('4');
    expectFiltersKept(previous);
  });

  it('keeps the active locale in the previous link', () => {
    nav.locale = 'en';
    nav.search = 'view=ops&page=2';
    render(<WorkCenter claims={rows} hasMore={false} currentPage={2} />);

    const previous = parse(screen.getByTestId('previous-page-button').getAttribute('href'));
    expect(previous.pathname).toBe('/en/admin/claims');
    expect(previous.searchParams.get('page')).toBe('1');
  });

  it.each([Number.NaN, -1, 1.5])(
    'shows no previous link for a page value that is not a positive integer (%s)',
    currentPage => {
      nav.search = 'view=ops';
      render(<WorkCenter claims={rows} hasMore={false} currentPage={currentPage} />);

      expect(screen.queryByTestId('previous-page-button')).toBeNull();
      expect(screen.getByTestId('work-center').querySelectorAll('a')).toHaveLength(0);
    }
  );
});
