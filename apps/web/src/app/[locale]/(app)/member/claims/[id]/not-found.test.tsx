import { render, within } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import LocaleNotFound from '@/app/[locale]/not-found';
import deClaims from '@/messages/de/claims.json';
import deCommon from '@/messages/de/common.json';
import enClaims from '@/messages/en/claims.json';
import enCommon from '@/messages/en/common.json';
import mkClaims from '@/messages/mk/claims.json';
import mkCommon from '@/messages/mk/common.json';
import sqClaims from '@/messages/sq/claims.json';
import sqCommon from '@/messages/sq/common.json';
import srClaims from '@/messages/sr/claims.json';
import srCommon from '@/messages/sr/common.json';
import MemberClaimNotFound from './not-found';

vi.unmock('next-intl');
type Translate = (key: string) => string;
const state = vi.hoisted(() => ({
  locale: 'sq',
  translators: {} as Record<string, (key: string) => string>,
}));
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
  { locale: 'sq', common: sqCommon, claims: sqClaims },
  { locale: 'en', common: enCommon, claims: enClaims },
  { locale: 'mk', common: mkCommon, claims: mkClaims },
  { locale: 'sr', common: srCommon, claims: srClaims },
  { locale: 'de', common: deCommon, claims: deClaims },
];

function selectCatalog({ locale, common, claims }: (typeof CATALOGS)[number]) {
  state.locale = locale;
  const notFound: Translate = createTranslator({
    locale,
    messages: common as Messages,
    namespace: 'common.notFound',
  });
  const continuity: Translate = createTranslator({
    locale,
    messages: claims as Messages,
    namespace: 'claims.detail.continuity',
  });
  state.translators = {
    'common.notFound': notFound,
    'claims.detail.continuity': continuity,
  };
  return { notFound, continuity };
}

describe('member case not-found recovery', () => {
  it('takes no props, so no case id, params or session can reach the page', () => {
    expect(MemberClaimNotFound).toHaveLength(0);
  });

  it.each(CATALOGS)('recovers to the $locale member case list', async catalog => {
    const { locale } = catalog;
    const { notFound, continuity } = selectCatalog(catalog);
    const view = render(await MemberClaimNotFound());
    const boundary = within(view.container).getByTestId('not-found-page');

    expect(boundary).toHaveAttribute('data-not-found-scope', 'locale-not-found');
    expect(within(view.container).getAllByTestId('not-found-page')).toHaveLength(1);
    // The member shell owns <main>; the boundary must not nest a second one.
    expect(view.container.querySelector('main')).toBeNull();
    expect(within(boundary).getByRole('heading', { level: 1 })).toHaveTextContent(
      notFound('title')
    );
    expect(boundary).toHaveTextContent(notFound('description'));

    const links = within(boundary).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', `/${locale}/member/claims`);
    expect(links[0]).toHaveTextContent(continuity('backToCases'));
    // No public-home fallback and no case-detail target.
    expect(links[0]).not.toHaveAttribute('href', `/${locale}`);
    expect(links[0].getAttribute('href')).not.toMatch(/\/member\/claims\/./);
    expect(boundary).not.toHaveTextContent(notFound('backHome'));
    view.unmount();
  });

  it.each(CATALOGS)('keeps the generic $locale denial copy of the locale page', async catalog => {
    const { locale } = catalog;
    selectCatalog(catalog);
    const member = render(await MemberClaimNotFound());
    const generic = render(await LocaleNotFound());
    const memberBoundary = within(member.container).getByTestId('not-found-page');
    const genericBoundary = within(generic.container).getByTestId('not-found-page');

    expect(within(memberBoundary).getByRole('heading', { level: 1 }).textContent).toBe(
      within(genericBoundary).getByRole('heading', { level: 1 }).textContent
    );
    expect(memberBoundary.dataset.notFoundScope).toBe(genericBoundary.dataset.notFoundScope);
    // The locale page outside the member shell keeps its public home link.
    expect(within(genericBoundary).getByRole('link')).toHaveAttribute('href', `/${locale}`);
    member.unmount();
    generic.unmount();
  });

  it('keeps every retained fallback uniquely named, with no shared DOM id', async () => {
    const { notFound } = selectCatalog(CATALOGS[0]);
    // React Activity can keep a previous case's fallback mounted next to the current one.
    const view = render(
      <>
        {await MemberClaimNotFound()}
        {await MemberClaimNotFound()}
      </>
    );

    const regions = within(view.container).getAllByRole('region', { name: notFound('title') });
    expect(regions).toHaveLength(2);
    for (const region of regions) expect(region).not.toHaveAttribute('aria-labelledby');
    const ids = [...view.container.querySelectorAll('[id]')].map(node => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    view.unmount();
  });
});
