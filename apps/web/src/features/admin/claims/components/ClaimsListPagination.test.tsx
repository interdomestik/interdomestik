import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { buildClaimsListPageHref, ClaimsListPagination } from './ClaimsListPagination';

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const labels = { previous: 'Previous', next: 'Next', navigation: 'Claims' };
const filters = { lifecycle: 'legal', search: 'ana maria', status: 'active', diaspora: 'diaspora' };

describe('buildClaimsListPageHref', () => {
  it('keeps the list filters, sets the page and drops the pool anchor', () => {
    expect(buildClaimsListPageHref({ ...filters, page: '2', poolAnchor: 'x' }, 3)).toBe(
      '/admin/claims?lifecycle=legal&search=ana+maria&status=active&diaspora=diaspora&page=3'
    );
  });

  it('omits page 1 and falls back to the bare list without filters', () => {
    expect(buildClaimsListPageHref({ page: '2' }, 1)).toBe('/admin/claims');
    expect(buildClaimsListPageHref({ status: ['active', 'closed'] }, 1)).toBe(
      '/admin/claims?status=active'
    );
  });
});

describe('ClaimsListPagination', () => {
  it('offers only next on the first page', () => {
    render(<ClaimsListPagination params={filters} page={1} totalPages={3} labels={labels} />);

    expect(screen.getByRole('navigation', { name: 'Claims' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Previous' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Next' }).getAttribute('href')).toBe(
      '/admin/claims?lifecycle=legal&search=ana+maria&status=active&diaspora=diaspora&page=2'
    );
  });

  it('offers both directions in the middle and only previous on the last page', () => {
    const { rerender } = render(
      <ClaimsListPagination params={{ page: '2' }} page={2} totalPages={3} labels={labels} />
    );
    expect(screen.getByRole('link', { name: 'Previous' })).toHaveAttribute('href', '/admin/claims');
    expect(screen.getByRole('link', { name: 'Next' })).toHaveAttribute(
      'href',
      '/admin/claims?page=3'
    );

    rerender(
      <ClaimsListPagination params={{ page: '3' }} page={3} totalPages={3} labels={labels} />
    );
    expect(screen.getByRole('link', { name: 'Previous' })).toHaveAttribute(
      'href',
      '/admin/claims?page=2'
    );
    expect(screen.queryByRole('link', { name: 'Next' })).not.toBeInTheDocument();
  });

  it('steps a page past the end back to the last real page, or to page 1 when nothing matches', () => {
    const { rerender } = render(
      <ClaimsListPagination params={{ page: '9' }} page={9} totalPages={3} labels={labels} />
    );
    expect(screen.getByRole('link', { name: 'Previous' })).toHaveAttribute(
      'href',
      '/admin/claims?page=3'
    );

    rerender(
      <ClaimsListPagination params={{ page: '4' }} page={4} totalPages={0} labels={labels} />
    );
    expect(screen.getByRole('link', { name: 'Previous' })).toHaveAttribute('href', '/admin/claims');
  });

  it('renders nothing for a single page', () => {
    const { container } = render(
      <ClaimsListPagination params={{}} page={1} totalPages={1} labels={labels} />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
