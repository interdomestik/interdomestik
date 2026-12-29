import deHeroMessages from '@/messages/de/hero.json';
import dePricingMessages from '@/messages/de/pricing.json';
import enHeroMessages from '@/messages/en/hero.json';
import enPricingMessages from '@/messages/en/pricing.json';
import mkHeroMessages from '@/messages/mk/hero.json';
import mkPricingMessages from '@/messages/mk/pricing.json';
import sqHeroMessages from '@/messages/sq/hero.json';
import sqPricingMessages from '@/messages/sq/pricing.json';
import srHeroMessages from '@/messages/sr/hero.json';
import srPricingMessages from '@/messages/sr/pricing.json';
import sqNav from '@/messages/sq/nav.json';
import mkNav from '@/messages/mk/nav.json';
import enNav from '@/messages/en/nav.json';
import deNav from '@/messages/de/nav.json';
import srNav from '@/messages/sr/nav.json';

export const heroMessagesByLocale = {
  sq: sqHeroMessages.hero,
  en: enHeroMessages.hero,
  mk: mkHeroMessages.hero,
  sr: srHeroMessages.hero,
  de: deHeroMessages.hero,
};

export const pricingMessagesByLocale = {
  sq: sqPricingMessages.pricing,
  en: enPricingMessages.pricing,
  mk: mkPricingMessages.pricing,
  sr: srPricingMessages.pricing,
  de: dePricingMessages.pricing,
};

export const MEMBER_CASES = [
  {
    locale: 'sq',
    primaryLabel: 'Hapni hapësirën time',
    secondaryLabel: 'Nisni një rast të ri',
    primaryHref: '/sq/member',
    secondaryHref: '/sq/member/claims/new',
  },
  {
    locale: 'en',
    primaryLabel: 'Open my member space',
    secondaryLabel: 'Start a new case',
    primaryHref: '/en/member',
    secondaryHref: '/en/member/claims/new',
  },
  {
    locale: 'mk',
    primaryLabel: 'Отворете го мојот простор',
    secondaryLabel: 'Започнете нов случај',
    primaryHref: '/mk/member',
    secondaryHref: '/mk/member/claims/new',
  },
  {
    locale: 'sr',
    primaryLabel: 'Otvorite moj prostor',
    secondaryLabel: 'Pokrenite novi slučaj',
    primaryHref: '/sr/member',
    secondaryHref: '/sr/member/claims/new',
  },
] as const;

export const navByLocale = {
  sq: sqNav.nav,
  mk: mkNav.nav,
  en: enNav.nav,
  de: deNav.nav,
  sr: srNav.nav,
};

export function countVisibleHomeWords(view: HTMLElement, labels: readonly string[] = []): number {
  const text = [...labels];
  const walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) text.push(walker.currentNode.textContent ?? '');
  return text.join(' ').match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
}

export function countWordsOutsideBenefits(view: HTMLElement, locale: keyof typeof navByLocale) {
  const closedView = view.cloneNode(true) as HTMLElement;
  closedView
    .querySelectorAll('details > :not(summary), [aria-labelledby="home-benefits-title"]')
    .forEach(node => node.remove());
  const hero = heroMessagesByLocale[locale];
  const labels = [
    hero.publicEntry.after.title,
    hero.story.services.title,
    hero.story.membership.title,
    hero.publicEntry.helpTitle,
  ];
  const withEntries = countVisibleHomeWords(closedView, labels);
  closedView.querySelectorAll('[data-testid^="public-home-entry-"]').forEach(node => node.remove());
  return { withEntries, withoutEntries: countVisibleHomeWords(closedView, labels) };
}
