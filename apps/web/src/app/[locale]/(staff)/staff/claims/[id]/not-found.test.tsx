import { render, within } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LocaleNotFound from '@/app/[locale]/not-found';
import deAgentClaims from '@/messages/de/agent-claims.json';
import deCommon from '@/messages/de/common.json';
import enAgentClaims from '@/messages/en/agent-claims.json';
import enCommon from '@/messages/en/common.json';
import mkAgentClaims from '@/messages/mk/agent-claims.json';
import mkCommon from '@/messages/mk/common.json';
import sqAgentClaims from '@/messages/sq/agent-claims.json';
import sqCommon from '@/messages/sq/common.json';
import srAgentClaims from '@/messages/sr/agent-claims.json';
import srCommon from '@/messages/sr/common.json';
import StaffClaimNotFound from './not-found';

vi.unmock('next-intl');
type Translate = (key: string) => string;
type SessionUser = { id: string; role: string; tenantId: string; branchId: string | null };
const state = vi.hoisted(() => ({
  locale: 'sq',
  translators: {} as Record<string, (key: string) => string>,
  session: null as { user: SessionUser } | null,
  authorityFailure: null as Error | null,
}));
// The request session the page and the queue read.
vi.mock('@/components/shell/session', () => ({
  getSessionSafe: () => Promise.resolve(state.session),
}));
// The session authority producer, minted from that same session: the real staff page authorizer
// and the real staff claim reader policy then decide whether the queue admits it.
vi.mock('@/lib/tenant-authority.server', async () => {
  const { mintTestTenantAuthority } =
    await import('@interdomestik/database/testing/tenant-authority');
  return {
    authorizeSessionUserTenant: (userId: string) => {
      if (state.authorityFailure) return Promise.reject(state.authorityFailure);
      const user = state.session?.user;
      if (user?.id !== userId) return Promise.resolve(null);
      return Promise.resolve(
        mintTestTenantAuthority(user.tenantId, {
          userId: user.id,
          role: user.role,
          branchId: user.branchId,
          purpose: 'session',
        })
      );
    },
  };
});
vi.mock('next/root-params', () => ({ locale: () => Promise.resolve(state.locale) }));
// Only a named language is answered: an unnamed call here fixes the default language for the page.
vi.mock('next-intl/server', () => ({
  setRequestLocale: () => undefined,
  getTranslations: ({ locale, namespace }: { locale: string; namespace: string }) =>
    locale === state.locale
      ? Promise.resolve(state.translators[namespace])
      : Promise.reject(new Error('the language of the address is not named')),
}));
// Mirrors the locale-aware Link (localePrefix 'always'): the target carries the locale it was given.
vi.mock('@/i18n/routing', () => ({
  Link: ({ href, locale, ...rest }: ComponentProps<'a'> & { locale?: string }) => (
    <a href={`/${locale ?? 'missing-locale'}${String(href)}`} {...rest} />
  ),
}));

type Messages = Parameters<typeof createTranslator>[0]['messages'];
const CATALOGS = [
  { locale: 'sq', common: sqCommon, claims: sqAgentClaims },
  { locale: 'en', common: enCommon, claims: enAgentClaims },
  { locale: 'mk', common: mkCommon, claims: mkAgentClaims },
  { locale: 'sr', common: srCommon, claims: srAgentClaims },
  { locale: 'de', common: deCommon, claims: deAgentClaims },
];

function selectCatalog({ locale, common, claims }: (typeof CATALOGS)[number]) {
  state.locale = locale;
  const notFound: Translate = createTranslator({
    locale,
    messages: common as Messages,
    namespace: 'common.notFound',
  });
  const queue: Translate = createTranslator({
    locale,
    messages: claims as Messages,
    namespace: 'agent-claims.claims',
  });
  state.translators = { 'common.notFound': notFound, 'agent-claims.claims': queue };
  return { notFound, queue };
}

function sessionFor(role: string, branchId: string | null) {
  state.authorityFailure = null;
  state.session = { user: { id: 'user-1', role, tenantId: 'tenant-a', branchId } };
}

describe('staff case not-found recovery', () => {
  beforeEach(() => sessionFor('staff', null));

  it('takes no props, so no case id, params or session can reach the page', () => {
    expect(StaffClaimNotFound).toHaveLength(0);
  });

  it.each(CATALOGS)('recovers to the $locale staff claims queue', async catalog => {
    const { locale } = catalog;
    const { notFound, queue } = selectCatalog(catalog);
    const view = render(await StaffClaimNotFound());
    const boundary = within(view.container).getByTestId('not-found-page');

    expect(boundary).toHaveAttribute('data-not-found-scope', 'locale-not-found');
    // The staff shell owns <main>; the boundary must not nest a second one.
    expect(view.container.querySelector('main')).toBeNull();
    expect(within(boundary).getByRole('heading', { level: 1 })).toHaveTextContent(
      notFound('title')
    );
    expect(boundary).toHaveTextContent(notFound('description'));

    const links = within(boundary).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', `/${locale}/staff/claims`);
    expect(links[0]).toHaveTextContent(queue('claims_queue'));
    // No public-home fallback, no case-detail target and no other portal.
    expect(links[0].getAttribute('href')).not.toMatch(/\/staff\/claims\/./);
    expect(links[0].getAttribute('href')).not.toMatch(/\/(admin|member|agent)\b/);
    expect(boundary).not.toHaveTextContent(notFound('backHome'));
    view.unmount();
  });

  it.each(CATALOGS)('keeps the generic $locale denial copy of the locale page', async catalog => {
    selectCatalog(catalog);
    const staff = render(await StaffClaimNotFound());
    const generic = render(await LocaleNotFound());
    const staffBoundary = within(staff.container).getByTestId('not-found-page');
    const genericBoundary = within(generic.container).getByTestId('not-found-page');

    expect(within(staffBoundary).getByRole('heading', { level: 1 }).textContent).toBe(
      within(genericBoundary).getByRole('heading', { level: 1 }).textContent
    );
    expect(staffBoundary.querySelector('[data-slot="state-text"]')?.textContent).toBe(
      genericBoundary.querySelector('[data-slot="state-text"]')?.textContent
    );
    expect(staffBoundary.querySelector('[data-slot="state-text"]')).not.toBeNull();
    expect(staffBoundary.dataset.notFoundScope).toBe(genericBoundary.dataset.notFoundScope);
    staff.unmount();
    generic.unmount();
  });

  it.each([
    ['staff', null],
    ['branch_manager', 'branch-a'],
  ])('offers the queue to a %s session the queue admits', async (role, branchId) => {
    selectCatalog(CATALOGS[0]);
    sessionFor(role, branchId);
    const view = render(await StaffClaimNotFound());
    expect(within(view.container).getByRole('link')).toHaveAttribute('href', '/sq/staff/claims');
    view.unmount();
  });

  // The staff layout admits a branch manager without a branch, but the queue's reader policy does
  // not; any other refused or undecidable session also gets the generic copy without a link.
  it.each([
    ['branch manager without a branch', () => sessionFor('branch_manager', null)],
    ['branch manager with a blank branch', () => sessionFor('branch_manager', '   ')],
    ['tenant admin', () => sessionFor('tenant_admin', null)],
    ['member', () => sessionFor('member', null)],
    ['missing session', () => (state.session = null)],
    [
      'failed authority',
      () => {
        sessionFor('staff', null);
        state.authorityFailure = new Error('authority unavailable');
      },
    ],
  ])('offers no queue link to a %s and keeps the generic copy', async (_label, arrange) => {
    const { notFound } = selectCatalog(CATALOGS[0]);
    arrange();
    const view = render(await StaffClaimNotFound());
    const boundary = within(view.container).getByTestId('not-found-page');
    expect(within(boundary).queryByRole('link')).toBeNull();
    expect(within(boundary).getByRole('heading', { level: 1 })).toHaveTextContent(
      notFound('title')
    );
    expect(boundary).toHaveTextContent(notFound('description'));
    expect(boundary).toHaveAttribute('data-not-found-scope', 'locale-not-found');
    view.unmount();
  });
});
