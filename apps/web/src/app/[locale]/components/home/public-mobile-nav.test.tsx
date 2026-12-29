import mkNav from '@/messages/mk/nav.json';
import sqNav from '@/messages/sq/nav.json';
import { createUseTranslationsMock } from '@/test/next-intl-mock';
import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicMobileNav } from './public-mobile-nav';

const context = vi.hoisted(() => ({
  pathname: '/',
  locale: 'sq',
  useSession: vi.fn(),
}));

vi.mock('@/lib/auth-client', () => ({ authClient: { useSession: context.useSession } }));
vi.mock('@/i18n/routing', () => ({
  usePathname: () => context.pathname,
  Link: ({ href, children, 'aria-current': current }: ComponentProps<'a'>) => (
    <a aria-current={current} href={`/${context.locale}${href === '/' ? '' : href}`}>
      {children}
    </a>
  ),
}));
vi.mock('next-intl', () => ({
  useTranslations: createUseTranslationsMock(() => (context.locale === 'mk' ? mkNav : sqNav)),
}));

describe('PublicMobileNav', () => {
  beforeEach(() => {
    context.pathname = '/';
    context.locale = 'sq';
    context.useSession.mockReturnValue({ data: null, error: null, isPending: false });
  });

  it.each([
    ['/', 'Ballina', '/sq'],
    ['/services', 'Shërbimet', '/sq/services'],
    ['/pricing', 'Planet', '/sq/pricing'],
    ['/help-now', 'Raporto', '/sq/help-now'],
  ])('marks only the current destination on %s', (pathname, label, href) => {
    context.pathname = pathname;
    render(<PublicMobileNav />);

    const navigation = screen.getByRole('navigation', { name: 'Navigimi publik' });
    expect(within(navigation).getAllByRole('link')).toHaveLength(4);
    const current = within(navigation).getAllByRole('link', { current: 'page' });
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAccessibleName(label);
    expect(current[0]).toHaveAttribute('href', href);
  });

  it('uses the MK labels and locale prefix', () => {
    context.locale = 'mk';
    render(<PublicMobileNav />);
    expect(screen.getByRole('link', { name: 'Почетна' })).toHaveAttribute('href', '/mk');
    expect(screen.getByRole('link', { name: 'Услуги' })).toHaveAttribute('href', '/mk/services');
    expect(screen.getByRole('link', { name: 'Планови' })).toHaveAttribute('href', '/mk/pricing');
    expect(screen.getByRole('link', { name: 'Пријави' })).toHaveAttribute('href', '/mk/help-now');
  });

  it.each(['/login', '/member', '/staff/claims', '/agent', '/admin', '/about'])(
    'is absent on %s',
    pathname => {
      context.pathname = pathname;
      render(<PublicMobileNav />);
      expect(screen.queryByRole('navigation')).toBeNull();
    }
  );

  it('follows the session as it settles, changes account, fails and recovers', () => {
    context.useSession.mockReturnValue({ data: null, isPending: true });
    const { rerender } = render(<PublicMobileNav />);
    expect(screen.queryByRole('navigation')).toBeNull();

    context.useSession.mockReturnValue({ data: null, isPending: false });
    rerender(<PublicMobileNav />);
    expect(screen.getByRole('navigation')).toBeVisible();

    context.useSession.mockReturnValue({
      data: { user: { id: 'synthetic-member', role: 'member' } },
    });
    rerender(<PublicMobileNav />);
    expect(screen.queryByRole('navigation')).toBeNull();

    context.useSession.mockReturnValue({ data: null, error: new Error('temporary failure') });
    rerender(<PublicMobileNav />);
    expect(screen.queryByRole('navigation')).toBeNull();

    context.useSession.mockReturnValue({ data: null, isRefetching: true });
    rerender(<PublicMobileNav />);
    expect(screen.queryByRole('navigation')).toBeNull();

    context.useSession.mockReturnValue({ data: null });
    rerender(<PublicMobileNav />);
    expect(screen.getByRole('navigation')).toBeVisible();
  });
});
