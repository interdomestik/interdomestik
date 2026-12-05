import deLegal from '@/messages/de/legal.json';
import mkLegal from '@/messages/mk/legal.json';
import srLegal from '@/messages/sr/legal.json';
import enLegal from '@/messages/en/legal.json';
import sqLegal from '@/messages/sq/legal.json';
import { getJsonNamespaceValue, getJsonTranslationValue } from '@/test/i18n-json-test-utils';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const locales = { de: deLegal, en: enLegal, mk: mkLegal, sq: sqLegal, sr: srLegal } as const;

vi.mock('next-intl/server', () => ({
  getTranslations: async (
    options?: { locale?: keyof typeof locales; namespace?: string } | string
  ) => {
    const locale = typeof options === 'string' ? 'en' : (options?.locale ?? 'en');
    const namespace = typeof options === 'string' ? options : options?.namespace;
    const messages = locales[locale];
    const scopedMessages = getJsonNamespaceValue(messages, namespace);

    return (key: string) => getJsonTranslationValue(scopedMessages, key);
  },
}));

import PrivacyPage from './_core.entry';

describe('PrivacyPage', () => {
  it.each(['sq', 'en', 'sr', 'mk', 'de'] as const)(
    'shows the privacy request address with the existing rights copy in %s',
    async locale => {
      render(await PrivacyPage({ params: Promise.resolve({ locale }) }));

      expect(screen.getByText(locales[locale].legal.privacy.sections.rights.body)).toBeVisible();
      expect(screen.getByRole('link', { name: 'privacy@interdomestik.com' })).toHaveAttribute(
        'href',
        'mailto:privacy@interdomestik.com'
      );
    }
  );

  it('renders the privacy body from translation content instead of hardcoded copy', async () => {
    const tree = await PrivacyPage({
      params: Promise.resolve({ locale: 'en' }),
    });

    render(tree);

    expect(screen.getByText(enLegal.legal.privacy.intro)).toBeInTheDocument();
    expect(screen.getByText(enLegal.legal.privacy.sections.handling.title)).toBeInTheDocument();
    expect(screen.getByText(enLegal.legal.privacy.sections.handling.body)).toBeInTheDocument();
    expect(screen.getByText(enLegal.legal.privacy.sections.rights.title)).toBeInTheDocument();
    expect(screen.getByText(enLegal.legal.privacy.sections.deletion.title)).toBeInTheDocument();
    expect(screen.getByText('POST /api/privacy/data-deletion')).toBeInTheDocument();
    expect(screen.getByText('{ "reason": "..." }')).toBeInTheDocument();
    expect(screen.getByText(enLegal.legal.privacy.sections.deletion.followup)).toBeInTheDocument();
  });

  it('renders localized privacy copy for the requested public locale', async () => {
    const tree = await PrivacyPage({
      params: Promise.resolve({ locale: 'sq' }),
    });

    render(tree);

    expect(screen.getByText(sqLegal.legal.privacy.title)).toBeInTheDocument();
    expect(screen.getByText(sqLegal.legal.privacy.intro)).toBeInTheDocument();
    expect(screen.getByText(sqLegal.legal.privacy.sections.rights.body)).toBeInTheDocument();
  });
});
