import mkHero from '@/messages/mk/hero.json';
import mkNav from '@/messages/mk/nav.json';
import mkPricing from '@/messages/mk/pricing.json';
import { createUseTranslationsMock } from '@/test/next-intl-mock';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PublicHomeView } from './public-home-view';

vi.mock('next-intl', () => ({
  useLocale: () => 'mk',
  useTranslations: createUseTranslationsMock(() => ({ ...mkHero, ...mkNav, ...mkPricing })),
}));

vi.mock('@/i18n/routing', () => ({
  Link: ({
    children,
    href,
    'data-testid': testId,
  }: ComponentProps<'a'> & { 'data-testid'?: string }) => (
    <a href={href} data-testid={testId}>
      {children}
    </a>
  ),
}));

function renderHome() {
  render(<PublicHomeView />);
}

describe('V8.3 public home', () => {
  it('contains the exact MK entries and plans in the hero card, with the report link after it', () => {
    renderHome();
    const intro = screen.getByTestId('public-home-intro');
    const card = within(intro);
    expect(card.getByRole('heading', { level: 1 })).toHaveAccessibleName(
      mkHero.hero.publicHome.title
    );
    const entries = card
      .getAllByRole('link')
      .map(link => link.querySelector('strong')?.textContent);
    expect(entries).toEqual([
      'Возило',
      'Имот',
      'Повреда',
      'Дијаспора',
      'Зелен картон',
      'Доцнење на лет',
      undefined,
    ]);
    expect(card.getByTestId('public-home-plans')).toHaveAccessibleName(
      mkHero.hero.publicHome.plans
    );
    expect(card.getByText(mkHero.hero.publicHome.assistance)).toBeVisible();
    const photo = intro.querySelector('img');
    expect(photo).toHaveAttribute('src', '/home/s04.webp');
    expect(photo).toHaveAttribute('alt', '');
    expect(photo).toHaveAttribute('width', '760');
    expect(photo).toHaveAttribute('height', '346');
    expect(photo).toHaveAttribute('loading', 'eager');
    expect(intro.nextElementSibling).toBe(screen.getByTestId('public-home-accident'));
  });

  it('shows service kinds and summaries before opening and counts the underlying rows', () => {
    renderHome();
    const copy = mkNav.nav.publicHome.benefits;
    const benefits = screen.getByRole('region', { name: copy.title });
    const filters = [
      { name: copy.all, scope: benefits },
      { name: copy.pilot, scope: within(benefits).getByRole('region', { name: copy.pilot }) },
      {
        name: copy.information,
        scope: within(benefits).getByRole('region', { name: copy.information }),
      },
      { name: copy.outside, scope: within(benefits).getByRole('region', { name: copy.outside }) },
    ];
    for (const { name, scope } of filters) {
      const count = scope.querySelectorAll('details').length;
      expect(
        within(benefits).getByRole('radio', { name: `${name} · ${count}` })
      ).toBeInTheDocument();
    }
    const photoHeights: Readonly<Record<string, number>> = { s04: 346, s06: 224 };
    for (const [code, service] of Object.entries(copy.services)) {
      const detail = benefits.querySelector(`#benefit-${code}`);
      const summary = detail?.querySelector('summary');
      expect(detail).not.toHaveAttribute('open');
      expect(summary).toHaveTextContent(code.toUpperCase());
      expect(summary).toHaveTextContent(service.title);
      const photo = summary?.querySelector('img');
      const width = code === 's04' ? 760 : 480;
      const height = photoHeights[code] ?? 219;
      expect(photo).toHaveAttribute('src', `/home/${code}.webp`);
      expect(photo).toHaveAttribute('alt', service.alt);
      expect(photo).toHaveAttribute('loading', 'lazy');
      expect(photo).toHaveAttribute('width', String(width));
      expect(photo).toHaveAttribute('height', String(height));
      const description = 'summary' in service ? service.summary : service.description;
      expect(summary).toHaveTextContent(description);
    }
    const assessment = benefits.querySelector('#benefit-s04 summary')!;
    expect(assessment).toHaveTextContent(copy.information);
    fireEvent.click(assessment);
    expect(within(benefits).getByText(copy.services.s04.description)).toBeVisible();
  });
});
