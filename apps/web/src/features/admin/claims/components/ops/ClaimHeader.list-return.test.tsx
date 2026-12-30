import { BranchHomeReturnContext } from '@/components/admin/branch-home-return';
import { act, render, screen } from '@testing-library/react';
import { Activity } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClaimHeader } from './ClaimHeader';
import { renderToStaticMarkup } from 'react-dom/server';
import { headerClaim } from './ClaimHeader.test-support';

// The claim page's own query string (useSearchParams).
const detailSearch = vi.hoisted(() => ({ value: '' }));

vi.mock('next-intl', async () =>
  (await import('./ClaimHeader.test-support')).headerTranslationsMock()
);
vi.mock('next/navigation', async () =>
  (await import('./ClaimHeader.test-support')).headerNavigationMock(() => detailSearch.value)
);
vi.mock('@/i18n/routing', async () =>
  (await import('./ClaimHeader.test-support')).headerRoutingMock()
);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../shared/ClaimOriginBadges', () => ({ ClaimOriginBadges: () => null }));
vi.mock('../shared/InfoPill', () => ({ InfoPill: () => null }));

const claim = headerClaim;

function fakeNavigation(paths: string[]) {
  const listeners = new Set<() => void>();
  const state = { paths };
  const entries = () => state.paths.map(path => ({ url: `${window.location.origin}${path}` }));
  const navigation = {
    get currentEntry() {
      return { index: state.paths.length - 1, url: entries().at(-1)?.url ?? null };
    },
    entries,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    go(next: string[]) {
      state.paths = next;
      act(() => listeners.forEach(listener => listener()));
    },
  };
  vi.stubGlobal('navigation', navigation);
  return navigation;
}

const backHref = () =>
  screen.getByRole('link', { name: 'admin.claims_page.title' }).getAttribute('href');

afterEach(() => {
  vi.unstubAllGlobals();
  detailSearch.value = '';
});

describe('ClaimHeader back-link to the claims list view, from tab history (1a n05)', () => {
  it('returns a branch-home case directly to the assigned branch in MK', () => {
    detailSearch.value = 'fromBranch=1';
    render(
      <BranchHomeReturnContext.Provider value="/admin/branches/assigned-a">
        <ClaimHeader claim={claim} locale="mk" />
      </BranchHomeReturnContext.Provider>
    );
    expect(screen.getByRole('link', { name: 'nav.office.myBranch' })).toHaveAttribute(
      'href',
      '/admin/branches/assigned-a'
    );
  });

  it('returns to the list filters and page this tab opened the claim from', () => {
    fakeNavigation([
      '/sq/admin/claims?view=list&lifecycle=legal&status=active&assigned=me&diaspora=diaspora&page=2',
      '/sq/admin/claims/claim-1',
    ]);
    render(<ClaimHeader claim={claim} locale="sq" />);
    expect(backHref()).toBe(
      '/admin/claims?lifecycle=legal&status=active&assigned=me&diaspora=diaspora&page=2'
    );
  });

  it.each([
    ['a deep link or new tab', ['/sq/admin/claims/claim-1']],
    [
      'another page before the claim',
      ['/sq/admin/claims?status=active', '/sq/admin/users/u-1', '/sq/admin/claims/claim-1'],
    ],
    [
      'the ops view of another route',
      ['/sq/admin/claims/claim-2?status=active', '/sq/admin/claims/claim-1'],
    ],
  ])('links to the plain list for %s', (_label, paths) => {
    fakeNavigation(paths);
    render(<ClaimHeader claim={claim} locale="sq" />);
    expect(backHref()).toBe('/admin/claims');
  });

  it('finds the list view for an id the lists write as one encoded segment (1a w67 w68)', () => {
    fakeNavigation([
      '/sq/admin/claims?status=active&page=2',
      '/sq/admin/claims/case%3A42',
      '/sq/admin/claims/case%3A42?documentsPage=2',
    ]);
    render(<ClaimHeader claim={{ ...claim, id: 'case:42' }} locale="sq" />);
    expect(backHref()).toBe('/admin/claims?status=active&page=2');
  });

  it('finds the Ops view for an encoded id (1a w68)', () => {
    fakeNavigation(['/sq/admin/claims?view=ops&page=1', '/sq/admin/claims/case%3A1']);
    render(<ClaimHeader claim={{ ...claim, id: 'case:1' }} locale="sq" />);
    expect(backHref()).toBe('/admin/claims?view=ops&page=1');
  });

  it.each([
    [
      'an id ending in a slash does not inherit the context of the id without it',
      'a/',
      ['/sq/admin/claims?status=active', '/sq/admin/claims/a', '/sq/admin/claims/a%2F'],
    ],
    [
      'a malformed history segment does not match the literal id',
      'case%ZZ',
      ['/sq/admin/claims?status=active', '/sq/admin/claims/case%ZZ', '/sq/admin/claims/case%25ZZ'],
    ],
    [
      'an encoded slash in the list route does not supply list params',
      'claim-1',
      ['/sq/admin%2Fclaims?view=ops&page=1', '/sq/admin/claims/claim-1'],
    ],
    [
      'an unlinkable id has no context',
      '..',
      ['/sq/admin/claims?status=active', '/sq/admin/claims/..'],
    ],
  ])('links to the plain list: %s', (_label, id, paths) => {
    fakeNavigation(paths);
    render(<ClaimHeader claim={{ ...claim, id }} locale="sq" />);
    expect(backHref()).toBe('/admin/claims');
  });

  it('links to the plain list without the Navigation API', () => {
    vi.stubGlobal('navigation', undefined);
    render(<ClaimHeader claim={claim} locale="sq" />);
    expect(backHref()).toBe('/admin/claims');
  });

  it('never carries the search text, an unknown view, the tenant or hostile values', () => {
    fakeNavigation([
      '/sq/admin/claims?search=Ana&view=javascript%3Ax&tenantId=tenant_mk&next=%2F%2Fevil.com&lifecycle=javascript%3Ax&status=closed&page=abc',
      '/sq/admin/claims/claim-1',
      '/sq/admin/claims/claim-1?correspondencePage=2',
    ]);
    render(<ClaimHeader claim={claim} locale="sq" />);
    expect(backHref()).toBe('/admin/claims?status=closed');
  });

  it('follows history changes and an Activity re-show', () => {
    const navigation = fakeNavigation([
      '/sq/admin/claims?status=active',
      '/sq/admin/claims/claim-1',
    ]);
    const view = render(
      <Activity mode="visible">
        <ClaimHeader claim={claim} locale="sq" />
      </Activity>
    );
    expect(backHref()).toBe('/admin/claims?status=active');
    view.rerender(
      <Activity mode="hidden">
        <ClaimHeader claim={claim} locale="sq" />
      </Activity>
    );
    navigation.go(['/sq/admin/claims/claim-1']);
    view.rerender(
      <Activity mode="visible">
        <ClaimHeader claim={claim} locale="sq" />
      </Activity>
    );
    expect(backHref()).toBe('/admin/claims');
  });

  it('goes exactly where the browser Back would: a pasted claim URL after a filtered list', () => {
    // Accepted by design: the previous entry of this tab is that list, as for browser Back.
    const navigation = fakeNavigation([
      '/sq/admin/claims?status=active&page=2',
      '/sq/admin/claims/claim-1',
    ]);
    render(<ClaimHeader claim={claim} locale="sq" />);
    const previous = new URL(navigation.entries()[0]!.url);
    expect(backHref()).toBe(`/admin/claims${previous.search}`);
  });

  describe("the claim URL's own query (fresh tab, no list in history)", () => {
    const OWN = 'search=Zqxw7&status=closed&view=grid&correspondencePage=2&staffSearch=x&page=3';

    it('carries only allow-listed list filters on first paint (server render)', () => {
      detailSearch.value = OWN;
      const html = renderToStaticMarkup(<ClaimHeader claim={claim} locale="sq" />);
      expect(html).toContain('href="/admin/claims?status=closed&amp;page=3"');
      expect(html).not.toContain('Zqxw7');
    });

    it('carries only allow-listed list filters after mount', () => {
      detailSearch.value = OWN;
      fakeNavigation(['/sq/admin/claims/claim-1']);
      render(<ClaimHeader claim={claim} locale="sq" />);
      expect(backHref()).toBe('/admin/claims?status=closed&page=3');
    });

    it('links to the plain list when the claim URL carries only a search', () => {
      detailSearch.value = 'search=Zqxw7';
      fakeNavigation(['/sq/admin/claims/claim-1']);
      render(<ClaimHeader claim={claim} locale="sq" />);
      expect(backHref()).toBe('/admin/claims');
    });
  });

  // The Ops Center keeps its view, and its pages count from 0 (page=1 is its second page).
  describe('the Ops Center view and its zero-based page', () => {
    it.each([
      ['view=ops&lifecycle=intake', '/admin/claims?view=ops&lifecycle=intake'],
      ['view=ops&page=1', '/admin/claims?view=ops&page=1'],
      ['view=ops&page=0', '/admin/claims?view=ops'],
      ['status=active&page=1', '/admin/claims?status=active'],
      ['view=list&status=active', '/admin/claims?status=active'],
      ['view=grid&status=active', '/admin/claims?status=active'],
      ['view=OPS&status=active', '/admin/claims?status=active'],
      ['view=&status=active', '/admin/claims?status=active'],
    ])('from the list entry ?%s the back link is %s', (listQuery, expected) => {
      fakeNavigation([`/sq/admin/claims?${listQuery}`, '/sq/admin/claims/claim-1']);
      render(<ClaimHeader claim={claim} locale="sq" />);
      expect(backHref()).toBe(expected);
    });

    it.each([
      ['view=ops&lifecycle=intake&search=Zqxw7', '/admin/claims?view=ops&lifecycle=intake'],
      ['view=ops&page=1', '/admin/claims?view=ops&page=1'],
    ])('from the claim URL ?%s: %s on first paint and after mount', (own, expected) => {
      detailSearch.value = own;
      expect(renderToStaticMarkup(<ClaimHeader claim={claim} locale="sq" />)).toContain(
        `href="${expected.replaceAll('&', '&amp;')}"`
      );
      fakeNavigation(['/sq/admin/claims/claim-1']);
      render(<ClaimHeader claim={claim} locale="sq" />);
      expect(backHref()).toBe(expected);
    });
  });
});
