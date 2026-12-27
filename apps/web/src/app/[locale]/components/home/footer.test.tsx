import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import deFooterMessages from '@/messages/de/footer.json';
import deHeroMessages from '@/messages/de/hero.json';
import enFooterMessages from '@/messages/en/footer.json';
import enHeroMessages from '@/messages/en/hero.json';
import mkFooterMessages from '@/messages/mk/footer.json';
import mkHeroMessages from '@/messages/mk/hero.json';
import sqFooterMessages from '@/messages/sq/footer.json';
import sqHeroMessages from '@/messages/sq/hero.json';
import srFooterMessages from '@/messages/sr/footer.json';
import srHeroMessages from '@/messages/sr/hero.json';
import { createUseTranslationsMock } from '@/test/next-intl-mock';

const hoisted = vi.hoisted(() => ({
  currentLocale: 'en' as 'de' | 'en' | 'mk' | 'sq' | 'sr',
}));

const localeMessages = {
  de: {
    footer: deFooterMessages.footer,
    hero: deHeroMessages.hero,
  },
  en: {
    footer: enFooterMessages.footer,
    hero: enHeroMessages.hero,
  },
  mk: {
    footer: mkFooterMessages.footer,
    hero: mkHeroMessages.hero,
  },
  sq: {
    footer: sqFooterMessages.footer,
    hero: sqHeroMessages.hero,
  },
  sr: {
    footer: srFooterMessages.footer,
    hero: srHeroMessages.hero,
  },
} as const;

vi.mock('next-intl', () => ({
  useLocale: () => hoisted.currentLocale,
  useTranslations: createUseTranslationsMock(() => localeMessages[hoisted.currentLocale]),
}));

vi.mock('@/i18n/routing', () => ({
  Link: ({
    children,
    href,
    prefetch,
    ...props
  }: {
    children: ReactNode;
    href: string;
    prefetch?: boolean;
  }) => (
    <a href={href} data-prefetch={prefetch} {...props}>
      {children}
    </a>
  ),
}));

import { Footer } from './footer';

function renderFooter(locale: keyof typeof localeMessages, tenantId?: string) {
  hoisted.currentLocale = locale;
  return render(<Footer tenantId={tenantId} />);
}

describe('Footer', () => {
  it.each(['privacy', 'terms', 'cookies'] as const)('disables prefetch for the %s link', key => {
    renderFooter('en');

    expect(screen.getByRole('link', { name: enFooterMessages.footer[key] })).toHaveAttribute(
      'data-prefetch',
      'false'
    );
  });

  it.each([
    {
      locale: 'de' as const,
      messages: deFooterMessages.footer,
    },
    {
      locale: 'en' as const,
      messages: enFooterMessages.footer,
    },
    {
      locale: 'mk' as const,
      messages: mkFooterMessages.footer,
    },
    {
      locale: 'sq' as const,
      messages: sqFooterMessages.footer,
    },
    {
      locale: 'sr' as const,
      messages: srFooterMessages.footer,
    },
  ])(
    'renders the legal and contact links from the $locale locale bundle',
    ({ locale, messages }) => {
      renderFooter(locale);

      expect(screen.getByRole('list')).not.toHaveAttribute('role');
      expect(screen.getByRole('link', { name: messages.privacy })).toHaveAttribute(
        'href',
        '/legal/privacy'
      );
      expect(screen.getByRole('link', { name: messages.terms })).toHaveAttribute(
        'href',
        '/legal/terms'
      );
      expect(screen.getByRole('link', { name: messages.cookies })).toHaveAttribute(
        'href',
        '/legal/cookies'
      );
      expect(screen.getByRole('link', { name: messages.emailUs })).toHaveAttribute(
        'href',
        'mailto:info@interdomestik.com'
      );
      const callLink = screen.getByTestId('footer-safety-net-call');
      const number = locale === 'mk' ? '38970337140' : '38349900600';
      expect(callLink).toHaveAttribute('href', `tel:+${number}`);
      expect(callLink).toHaveAccessibleName(messages.contact);
      // The same page says that the office answers during working hours.
      expect(screen.getByRole('contentinfo')).not.toHaveTextContent('24/7');
      const whatsappLink = screen.getByTestId('footer-safety-net-whatsapp');
      expect(whatsappLink).toHaveAttribute('href', `https://wa.me/${number}`);
      expect(whatsappLink).toHaveAccessibleName(
        localeMessages[locale].hero.publicEntry.whatsappAction
      );
      expect(screen.getByText(messages.disclaimer)).toBeInTheDocument();
    }
  );

  it.each(['sq', 'mk'] as const)('names no office in %s until the country is known', locale => {
    hoisted.currentLocale = locale;
    render(<Footer countryPending />);
    expect(screen.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual([
      '/legal/privacy',
      '/legal/terms',
      '/legal/cookies',
      'mailto:info@interdomestik.com',
    ]);
  });

  it('never shows the number of Kosovo on a page of North Macedonia', () => {
    renderFooter('sq', 'tenant_mk');
    expect(screen.getByTestId('footer-safety-net-call')).toHaveAttribute(
      'href',
      'tel:+38970337140'
    );
    expect(screen.getByTestId('footer-safety-net-whatsapp')).toHaveAttribute(
      'href',
      'https://wa.me/38970337140'
    );
  });
});
