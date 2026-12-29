import mkNav from '@/messages/mk/nav.json';
import { render, screen } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { Suspense } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicFrame } from './public-frame';

const state = vi.hoisted(() => ({ headers: new Headers() }));
// The table of hosts has its own tests; here only what the frame makes of the answer.
vi.mock('@/lib/tenant/public-admission-tenant', () => ({
  resolvePublicAdmission: (headers: Headers) =>
    ({
      'mk.example': { kind: 'country', tenantId: 'tenant_mk' },
      'door.example': { kind: 'door', tenantId: 'tenant_ks' },
    })[headers.get('host') ?? ''] ?? null,
}));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(state.headers) }));
vi.mock('next-intl/server', () => ({
  getMessages: () =>
    Promise.resolve({
      ...mkNav,
      pricing: { title: 'not for the header' },
      common: { localeSaveError: 'failed', localeSwitchUnsaved: 'unsaved', other: 'not for it' },
    }),
}));
vi.mock('next-intl/navigation', () => ({ createNavigation: () => ({}) }));
vi.mock('next-intl/routing', () => ({ defineRouting: (config: unknown) => config }));
vi.mock('next-intl', () => ({
  NextIntlClientProvider: ({
    children,
    messages,
    locale,
  }: {
    children: ReactNode;
    messages: Record<string, unknown>;
    locale: string;
  }) => (
    <div data-testid="provider" data-locale={locale} data-messages={JSON.stringify(messages)}>
      {children}
    </div>
  ),
}));
vi.mock('./home/header', () => ({
  Header: ({ keepsPage }: { keepsPage?: boolean }) => (
    <header data-keeps-page={String(keepsPage)} />
  ),
}));
vi.mock('./home/footer', () => ({
  Footer: ({ tenantId }: { tenantId?: string | null }) => (
    <footer data-tenant={tenantId ?? 'none'} />
  ),
}));
vi.mock('./home/public-mobile-nav', () => ({
  PublicMobileNav: ({ labels }: { labels: Record<string, string> }) => (
    <nav aria-label={labels.label} data-labels={JSON.stringify(labels)} />
  ),
}));

type Element = ReactElement<Record<string, unknown>>;

function footerSlot(frame: Element) {
  const slot = (frame.props.children as Element[]).find(child => child.type === Suspense);
  if (!slot) throw new Error('the footer does not wait on its own');
  return slot.props as { fallback: Element; children: Element };
}

/** Runs the async part that a browser test runner cannot render. */
async function countryFooter(frame: Element) {
  const { children } = footerSlot(frame);
  return (children.type as () => Promise<Element>)();
}

describe('PublicFrame', () => {
  beforeEach(() => {
    state.headers = new Headers();
  });

  it('puts the home header before the page and gives it only its own texts', async () => {
    const frame = (await PublicFrame({ children: <main>page</main>, locale: 'mk' })) as Element;
    const [head, page, , bar] = frame.props.children as Element[];
    render(
      <>
        {head}
        {page}
        {bar}
      </>
    );
    const banner = screen.getByRole('banner');
    expect(banner).toHaveAttribute('data-keeps-page', 'true');
    expect(banner.compareDocumentPosition(screen.getByRole('main'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    const provider = screen.getByTestId('provider');
    expect(provider).toHaveAttribute('data-locale', 'mk');
    expect(JSON.parse(provider.dataset.messages!)).toEqual({
      ...mkNav,
      common: { localeSaveError: 'failed', localeSwitchUnsaved: 'unsaved' },
    });
    const navigation = screen.getByRole('navigation', {
      name: mkNav.nav.publicHome.bottomNav.label,
    });
    expect(provider).not.toContainElement(navigation);
    expect(JSON.parse(navigation.dataset.labels!)).toEqual({
      ...mkNav.nav.publicHome.bottomNav,
      services: mkNav.nav.services,
    });
  });

  it.each([
    ['mk.example', 'tenant_mk'],
    ['door.example', 'none'],
    ['unknown.example', 'none'],
  ])('shows on %s the contacts of %s', async (host, tenant) => {
    state.headers = new Headers({ host });
    const frame = (await PublicFrame({ children: null, locale: 'sq' })) as Element;
    render(await countryFooter(frame));
    expect(screen.getByRole('contentinfo')).toHaveAttribute('data-tenant', tenant);
    // Until the host is known, no office is named.
    expect(footerSlot(frame).fallback.props).toEqual({ countryPending: true });
  });
});
