import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import enFooterMessages from '@/messages/en/footer.json';
import sqFooterMessages from '@/messages/sq/footer.json';
import { createUseTranslationsMock } from '@/test/next-intl-mock';

const hoisted = vi.hoisted(() => ({
  currentLocale: 'en' as 'en' | 'sq',
}));

const localeMessages = {
  en: {
    footer: enFooterMessages.footer,
  },
  sq: {
    footer: sqFooterMessages.footer,
  },
} as const;

vi.mock('next-intl', () => ({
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

vi.mock('@/lib/contact', () => ({
  contactInfo: {
    phone: '+383 49 900 600',
    telHref: 'tel:+38349900600',
    whatsapp: 'https://wa.me/38349900600',
  },
}));

import { Footer } from './footer';

function renderFooter(locale: 'en' | 'sq') {
  hoisted.currentLocale = locale;
  return render(<Footer />);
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
      locale: 'en' as const,
      messages: enFooterMessages.footer,
    },
    {
      locale: 'sq' as const,
      messages: sqFooterMessages.footer,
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
        'mailto:support@interdomestik.com'
      );
      expect(screen.getByText(messages.hotlineLabel)).toBeInTheDocument();
      expect(screen.getByTestId('footer-safety-net-call')).toHaveAttribute(
        'href',
        'tel:+38349900600'
      );
      const whatsappLink = screen.getByTestId('footer-safety-net-whatsapp');
      expect(whatsappLink).toHaveAttribute('href', 'https://wa.me/38349900600');
      expect(whatsappLink).toHaveAccessibleName(messages.safetyNet.whatsapp);
      expect(screen.getByText(messages.disclaimer)).toBeInTheDocument();
    }
  );
});
