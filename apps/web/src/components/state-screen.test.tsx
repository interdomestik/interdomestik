import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SponsorError, SponsorNotFound } from '@/features/sponsors/route-state';
import commonMessages from '@/messages/mk/common.json';
import sponsorMessages from '@/messages/mk/sponsors.json';
import { BrandedNotFound, type NotFoundFrame } from './branded-not-found';

const routing = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next-intl', async () => {
  const { createUseTranslationsMock } = await import('@/test/next-intl-mock');
  const { default: common } = await import('@/messages/mk/common.json');
  const { default: sponsors } = await import('@/messages/mk/sponsors.json');
  return { useTranslations: createUseTranslationsMock(() => ({ ...common, ...sponsors })) };
});
vi.mock('@/i18n/routing', () => ({
  usePathname: () => routing.pathname,
  Link: ({ href, children, ...props }: React.ComponentProps<'a'>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const copy = commonMessages.common.notFound;

describe('the not-found screen', () => {
  it.each<[NotFoundFrame, number, number]>([
    ['none', 1, 1],
    ['public', 1, 0],
    ['shell', 0, 0],
  ])('inside the frame "%s" has %d main and %d own bar', (frame, mains, bars) => {
    render(<BrandedNotFound copy={copy} homeHref="/mk" scope="locale" frame={frame} />);
    expect(screen.queryAllByRole('main')).toHaveLength(mains);
    expect(screen.queryAllByRole('banner')).toHaveLength(bars);
    const page = screen.getByTestId('not-found-page');
    expect(page).toHaveAttribute('data-not-found-scope', 'locale-not-found');
    expect(within(page).getByRole('heading', { level: 1 })).toHaveTextContent(copy.title);
    expect(within(page).getByRole('link', { name: copy.backHome })).toHaveAttribute('href', '/mk');
  });
});

describe('the sponsor states', () => {
  beforeEach(() => {
    routing.pathname = '/';
  });

  it.each(['staff', 'agent', 'admin'])('leads back to the list of the %s portal', portal => {
    routing.pathname = `/${portal}/sponsors/sponsor-1/terms/term-1`;
    const back = { name: sponsorMessages.sponsors.backToSponsors };
    const view = render(<SponsorNotFound />);
    expect(screen.getByRole('link', back)).toHaveAttribute('href', `/${portal}/sponsors`);
    view.unmount();
    render(<SponsorError reset={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      sponsorMessages.sponsors.errors.unavailable
    );
    expect(screen.getByRole('link', back)).toHaveAttribute('href', `/${portal}/sponsors`);
  });

  it('does not lead a failed list back to itself', () => {
    routing.pathname = '/staff/sponsors';
    const reset = vi.fn();
    render(<SponsorError reset={reset} />);
    expect(screen.queryByRole('link')).toBeNull();
    screen.getByRole('button', { name: sponsorMessages.sponsors.retry }).click();
    expect(reset).toHaveBeenCalledOnce();
  });
});
