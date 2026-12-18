import catalog from '@/messages/en/staff-correspondence.json';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { MouseEvent, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ClaimCorrespondenceList } from './ClaimCorrespondenceList';
import { claimId, outbound } from './claim-case-register.test-fixture';

vi.unmock('next-intl');
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/actions/staff-claims/correspondence', () => ({
  setCorrespondenceFollowUp: vi.fn(),
}));
// Exposes the navigation options the shared mock drops, so paging can prove it keeps the scroll.
vi.mock('@/i18n/routing', () => ({
  Link: ({
    children,
    href,
    className,
    prefetch,
    scroll,
    onClick,
  }: {
    children: ReactNode;
    href: string;
    className?: string;
    prefetch?: boolean;
    scroll?: boolean;
    onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
  }) => (
    <a
      href={href}
      onClick={event => {
        // Like Next Link: the caller's handler runs first, then the link takes over navigation.
        onClick?.(event);
        event.preventDefault();
      }}
      className={className}
      data-prefetch={String(prefetch)}
      data-scroll={String(scroll)}
    >
      {children}
    </a>
  ),
}));

const copy = catalog['staff-correspondence'].list;

function show(view: ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={catalog}>
      {view}
    </NextIntlClientProvider>
  );
}

function pageLinks() {
  const pages = within(screen.getByRole('navigation', { name: copy.pages }));
  return {
    previous: pages.getByRole('link', { name: copy.previous }),
    next: pages.getByRole('link', { name: copy.next }),
  };
}

function expectStaysOnList(link: HTMLElement) {
  expect(link).toHaveAttribute('data-scroll', 'false');
  expect(link).toHaveAttribute('data-prefetch', 'false');
  expect(link.className).toContain('min-h-11');
  expect(link.className).toContain('focus-visible:outline-2');
}

describe('correspondence paging keeps the reader at the list', () => {
  it('pages the staff case without scrolling to the top and keeps the evidence page', () => {
    show(
      <ClaimCorrespondenceList
        claimId={claimId}
        canWrite={false}
        entries={[outbound]}
        documents={[]}
        page={2}
        evidencePage={3}
        perPage={20}
        total={45}
      />
    );
    const { previous, next } = pageLinks();
    expect(previous).toHaveAttribute(
      'href',
      `/staff/claims/${claimId}?correspondencePage=1&evidencePage=3`
    );
    expect(next).toHaveAttribute(
      'href',
      `/staff/claims/${claimId}?correspondencePage=3&evidencePage=3`
    );
    expectStaysOnList(previous);
    expectStaysOnList(next);
  });

  it('pages the admin dossier without scrolling and keeps the queue context', () => {
    show(
      <ClaimCorrespondenceList
        claimId="claim/a b"
        canWrite={false}
        entries={[outbound]}
        documents={[]}
        page={2}
        perPage={20}
        total={60}
        adminQuery={{ documentsAfter: 'doc-3', staffAfter: 'staff-9', staffSearch: 'Alex A' }}
      />
    );
    const { previous, next } = pageLinks();
    const context = 'documentsAfter=doc-3&staffAfter=staff-9&staffSearch=Alex+A';
    expect(previous).toHaveAttribute(
      'href',
      `/admin/claims/claim%2Fa%20b?correspondencePage=1&${context}`
    );
    expect(next).toHaveAttribute(
      'href',
      `/admin/claims/claim%2Fa%20b?correspondencePage=3&${context}`
    );
    expectStaysOnList(previous);
    expectStaysOnList(next);
  });

  it('offers only the link that leads to an existing page at either end', () => {
    const view = show(
      <ClaimCorrespondenceList
        claimId={claimId}
        canWrite={false}
        entries={[outbound]}
        documents={[]}
        page={1}
        perPage={20}
        total={21}
      />
    );
    const first = within(screen.getByRole('navigation', { name: copy.pages }));
    expect(first.queryByRole('link', { name: copy.previous })).not.toBeInTheDocument();
    expectStaysOnList(first.getByRole('link', { name: copy.next }));
    view.unmount();

    show(
      <ClaimCorrespondenceList
        claimId={claimId}
        canWrite={false}
        entries={[outbound]}
        documents={[]}
        page={2}
        perPage={20}
        total={21}
      />
    );
    const last = within(screen.getByRole('navigation', { name: copy.pages }));
    expect(last.queryByRole('link', { name: copy.next })).not.toBeInTheDocument();
    expectStaysOnList(last.getByRole('link', { name: copy.previous }));
  });

  it('renders no paging controls for a single page or an empty register', () => {
    const view = show(
      <ClaimCorrespondenceList
        claimId={claimId}
        canWrite={false}
        entries={[outbound]}
        documents={[]}
        perPage={20}
        total={20}
      />
    );
    expect(screen.queryByRole('navigation', { name: copy.pages })).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    view.unmount();

    show(
      <ClaimCorrespondenceList claimId={claimId} canWrite={false} entries={[]} documents={[]} />
    );
    expect(screen.getByText(copy.empty)).toBeVisible();
    expect(screen.queryByRole('navigation', { name: copy.pages })).not.toBeInTheDocument();
  });

  it('clamps an out-of-range page so Previous leads to the real last page', () => {
    show(
      <ClaimCorrespondenceList
        claimId={claimId}
        canWrite={false}
        entries={[]}
        documents={[]}
        page={4}
        perPage={20}
        total={21}
      />
    );
    const pages = within(screen.getByRole('navigation', { name: copy.pages }));
    expect(pages.getByRole('link', { name: copy.previous })).toHaveAttribute(
      'href',
      `/staff/claims/${claimId}?correspondencePage=2`
    );
    expect(pages.queryByRole('link', { name: copy.next })).not.toBeInTheDocument();
  });

  it('offers a way back from an out-of-range page of a single-page register', () => {
    show(
      <ClaimCorrespondenceList
        claimId={claimId}
        canWrite={false}
        entries={[]}
        documents={[]}
        page={3}
        perPage={20}
        total={5}
      />
    );
    const pages = within(screen.getByRole('navigation', { name: copy.pages }));
    expect(pages.getByRole('link', { name: copy.previous })).toHaveAttribute(
      'href',
      `/staff/claims/${claimId}?correspondencePage=1`
    );
  });
});

describe('keyboard focus survives paging to either end', () => {
  function register(page: number) {
    return (
      <NextIntlClientProvider locale="en" messages={catalog}>
        <ClaimCorrespondenceList
          claimId={claimId}
          canWrite={false}
          entries={[outbound]}
          documents={[]}
          page={page}
          perPage={20}
          total={21}
        />
      </NextIntlClientProvider>
    );
  }

  it('moves focus to Previous when Next leads to the last page', () => {
    const view = render(register(1));
    const next = screen.getByRole('link', { name: copy.next });
    next.focus();
    fireEvent.click(next);
    view.rerender(register(2));
    expect(next).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: copy.previous })).toHaveFocus();
  });

  it('moves focus to Next when Previous leads to the first page', () => {
    const view = render(register(2));
    const previous = screen.getByRole('link', { name: copy.previous });
    previous.focus();
    fireEvent.click(previous);
    view.rerender(register(1));
    expect(previous).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: copy.next })).toHaveFocus();
  });

  it('does not take focus when the page changes without a paging activation', () => {
    const view = render(register(1));
    view.rerender(register(2));
    expect(document.body).toHaveFocus();
  });

  it('moves focus to the register heading when Enter on Previous leads to a one-page register', async () => {
    // Five entries, opened at the out-of-range ?correspondencePage=3: page 1 has no pager at all.
    function single(page: number) {
      return (
        <NextIntlClientProvider locale="en" messages={catalog}>
          <ClaimCorrespondenceList
            claimId={claimId}
            canWrite={false}
            entries={page === 1 ? [outbound] : []}
            documents={[]}
            page={page}
            perPage={20}
            total={5}
          />
        </NextIntlClientProvider>
      );
    }
    const view = render(single(3));
    const user = userEvent.setup();
    const previous = screen.getByRole('link', { name: copy.previous });
    act(() => previous.focus());
    await user.keyboard('{Enter}');
    view.rerender(single(1));

    expect(screen.queryByRole('navigation', { name: copy.pages })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: copy.title })).toHaveFocus();
  });

  describe.each([
    ['staff', undefined],
    ['admin', { staffSearch: 'Alex A' }],
  ] as const)('%s register', (_route, adminQuery) => {
    function twoPages(page: number) {
      return (
        <NextIntlClientProvider locale="en" messages={catalog}>
          <ClaimCorrespondenceList
            claimId={claimId}
            canWrite={false}
            entries={[outbound]}
            documents={[]}
            page={page}
            perPage={20}
            total={21}
            adminQuery={adminQuery}
          />
        </NextIntlClientProvider>
      );
    }

    it.each([
      ['Ctrl', { ctrlKey: true }],
      ['Cmd', { metaKey: true }],
      ['Shift', { shiftKey: true }],
      ['Alt', { altKey: true }],
    ])(
      'leaves focus alone on Back after a %s-click opened Previous elsewhere',
      (_key, modifier) => {
        const view = render(twoPages(2));
        fireEvent.click(screen.getByRole('link', { name: copy.previous }), modifier);
        // The tab stays on page 2; browser Back then returns it to page 1.
        act(() => {
          globalThis.dispatchEvent(new PopStateEvent('popstate'));
        });
        view.rerender(twoPages(1));
        expect(document.body).toHaveFocus();
      }
    );

    it.each([
      ['Ctrl-click', { ctrlKey: true }],
      ['middle-button click', { button: 1 }],
    ])('records no activation for a %s even without a popstate', (_kind, init) => {
      const view = render(twoPages(2));
      fireEvent.click(screen.getByRole('link', { name: copy.previous }), init);
      view.rerender(twoPages(1));
      expect(document.body).toHaveFocus();
    });

    it('drops a pending activation when Back navigates before the paging link lands', () => {
      const view = render(twoPages(2));
      fireEvent.click(screen.getByRole('link', { name: copy.previous }));
      act(() => {
        globalThis.dispatchEvent(new PopStateEvent('popstate'));
      });
      view.rerender(twoPages(1));
      expect(document.body).toHaveFocus();
    });

    it('still recovers focus after a plain click on Previous', () => {
      const view = render(twoPages(2));
      const previous = screen.getByRole('link', { name: copy.previous });
      previous.focus();
      fireEvent.click(previous);
      view.rerender(twoPages(1));
      expect(screen.getByRole('link', { name: copy.next })).toHaveFocus();
    });
  });
});
