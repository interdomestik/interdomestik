import { render, within } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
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
const state = vi.hoisted(() => ({
  locale: 'sq',
  translators: {} as Record<string, (key: string) => string>,
}));
vi.mock('next-intl/server', () => ({
  getLocale: () => Promise.resolve(state.locale),
  getTranslations: (namespace: string) => Promise.resolve(state.translators[namespace]),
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

describe('staff case not-found recovery', () => {
  it('takes no props, so no case id, params or session can reach the page', () => {
    expect(StaffClaimNotFound.length).toBe(0);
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
    expect(staffBoundary.querySelector('p:not(:first-child)')?.textContent).toBe(
      genericBoundary.querySelector('p:not(:first-child)')?.textContent
    );
    expect(staffBoundary.dataset.notFoundScope).toBe(genericBoundary.dataset.notFoundScope);
    staff.unmount();
    generic.unmount();
  });
});
