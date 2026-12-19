import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ClaimDetailPageLinks } from './ClaimDetailReadControls';

type HrefObject = { pathname: string; query: Record<string, string> };

vi.mock('@/i18n/routing', () => ({
  Link: ({
    href,
    prefetch,
    scroll,
    className,
    children,
  }: {
    href: HrefObject;
    prefetch?: boolean;
    scroll?: boolean;
    className?: string;
    children: ReactNode;
  }) => (
    <a
      href={`${href.pathname}?${new URLSearchParams(href.query)}`}
      data-prefetch={String(prefetch)}
      data-scroll={String(scroll)}
      className={className}
    >
      {children}
    </a>
  ),
}));
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));

const search = {
  correspondencePage: '2',
  documentsAfter: 'doc-25',
  staffAfter: 'staff-25',
  staffSearch: 'Alex',
};

function query(link: HTMLElement) {
  const url = new URL(link.getAttribute('href')!, 'http://localhost');
  return { pathname: url.pathname, params: Object.fromEntries(url.searchParams) };
}

function expectSamePageControl(link: HTMLElement) {
  expect(link).toHaveAttribute('data-scroll', 'false');
  expect(link).toHaveAttribute('data-prefetch', 'false');
  expect(link).toHaveClass('min-h-11', 'min-w-11', 'focus-visible:ring-2');
}

describe('ClaimDetailPageLinks same-page paging', () => {
  it.each([
    ['documentsAfter', 'evidence.title', { staffAfter: 'staff-25' }],
    ['staffAfter', 'assignment.label', { documentsAfter: 'doc-25' }],
  ] as const)(
    'keeps the reading position and every other filter for %s',
    async (cursorKey, label, otherCursor) => {
      render(
        await ClaimDetailPageLinks({
          claimId: 'claim/1',
          cursorKey,
          search,
          nextCursor: 'next-50',
        })
      );

      const nav = screen.getByRole('navigation', { name: label });
      expect(nav).toHaveClass('flex-wrap');
      const first = within(nav).getByRole('link', { name: 'first_page' });
      const next = within(nav).getByRole('link', { name: 'next' });
      const shared = { correspondencePage: '2', staffSearch: 'Alex', ...otherCursor };

      expect(query(first)).toEqual({ pathname: '/admin/claims/claim%2F1', params: shared });
      expect(query(next)).toEqual({
        pathname: '/admin/claims/claim%2F1',
        params: { ...shared, [cursorKey]: 'next-50' },
      });
      for (const link of [first, next]) expectSamePageControl(link);
    }
  );

  it('offers only next on the first page, without a first-page link', async () => {
    const firstPage = { correspondencePage: '2', staffAfter: 'staff-25', staffSearch: 'Alex' };
    render(
      await ClaimDetailPageLinks({
        claimId: 'claim-1',
        cursorKey: 'documentsAfter',
        search: firstPage,
        nextCursor: 'doc-25',
      })
    );

    expect(screen.queryByRole('link', { name: 'first_page' })).not.toBeInTheDocument();
    const next = screen.getByRole('link', { name: 'next' });
    expect(query(next).params).toEqual({ ...firstPage, documentsAfter: 'doc-25' });
    expectSamePageControl(next);
  });

  it('renders no paging controls when there is a single page', async () => {
    const { container } = render(
      await ClaimDetailPageLinks({
        claimId: 'claim-1',
        cursorKey: 'staffAfter',
        search: { staffSearch: 'Alex' },
        nextCursor: null,
      })
    );

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});
