import enDashboard from '@/messages/en/dashboard.json';
import mkDashboard from '@/messages/mk/dashboard.json';
import { getJsonNamespaceValue, getJsonTranslationValue } from '@/test/i18n-json-test-utils';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl/server', () => ({
  getTranslations: (options?: { locale?: 'en' | 'mk'; namespace?: string }) => {
    const messages = options?.locale === 'mk' ? mkDashboard : enDashboard;
    const scopedMessages = getJsonNamespaceValue(messages, options?.namespace);

    return Promise.resolve((key: string) => getJsonTranslationValue(scopedMessages, key));
  },
  setRequestLocale: vi.fn(),
}));

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

import IncidentGuidePage from './page';

describe('Incident guide → Green Card guidance link', () => {
  it.each([
    ['en', enDashboard],
    ['mk', mkDashboard],
  ] as const)(
    'links the %s guide to the member Green Card page with the dashboard label',
    async (locale, messages) => {
      render(await IncidentGuidePage({ params: Promise.resolve({ locale }) }));

      expect(
        screen.getByRole('link', {
          name: getJsonTranslationValue(messages.dashboard.home_grid, 'cta_green_card'),
        })
      ).toHaveAttribute('href', '/member/green-card');
    }
  );

  it('keeps the support fallback and the explicit claim step, with no form or external link', async () => {
    render(await IncidentGuidePage({ params: Promise.resolve({ locale: 'en' }) }));

    expect(
      screen.getByRole('link', {
        name: getJsonTranslationValue(
          enDashboard.dashboard,
          'member_cta_pages.incident_guide.secondary'
        ),
      })
    ).toHaveAttribute('href', '/member/help');
    expect(
      screen.getByRole('link', {
        name: getJsonTranslationValue(
          enDashboard.dashboard,
          'member_cta_pages.incident_guide.primary'
        ),
      })
    ).toHaveAttribute('href', '/member/claims/new');

    const hrefs = screen.getAllByRole('link').map(link => link.getAttribute('href'));
    expect(hrefs).toHaveLength(3);
    for (const href of hrefs) {
      expect(href).toMatch(/^\/member\//);
    }
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });
});
