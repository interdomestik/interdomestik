import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as navigation from 'next/navigation';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { COOKIE_CONSENT_COOKIE_NAME, COOKIE_CONSENT_STORAGE_KEY } from '@/lib/cookie-consent';
import { CookieConsentBanner } from './cookie-consent-banner';

const bannerCss = readFileSync(resolve(__dirname, 'cookie-consent-banner.css'), 'utf8');

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => {
    const map: Record<string, string> = {
      title: 'Cookie Settings',
      description: 'We use cookies to improve your experience.',
      details:
        "By clicking 'Accept', you agree to our use of cookies for analytics and personalized content.",
      accept: 'Accept All',
      decline: 'Necessary Only',
    };
    return map[key] ?? key;
  },
}));

describe('CookieConsentBanner', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    document.cookie = `${COOKIE_CONSENT_COOKIE_NAME}=; Max-Age=0; Path=/`;
    vi.restoreAllMocks();
  });

  it('renders when no consent has been stored', async () => {
    render(<CookieConsentBanner />);

    expect(await screen.findByTestId('cookie-consent-banner')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Accept All' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Necessary Only' })).toBeInTheDocument();
  });

  it('puts cookie settings before the choices and reveals the full existing copy on demand', async () => {
    const user = userEvent.setup();
    render(<CookieConsentBanner />);

    const banner = await screen.findByTestId('cookie-consent-banner');
    const summary = screen.getByText('Cookie Settings').closest('summary');
    const disclosure = banner.querySelector('details');
    expect(disclosure).not.toHaveAttribute('open');

    await user.tab();
    expect(summary).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Necessary Only' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Accept All' })).toHaveFocus();

    await user.click(screen.getByText('Cookie Settings'));
    expect(disclosure).toHaveAttribute('open');
    expect(disclosure).toHaveTextContent('We use cookies to improve your experience.');
    expect(disclosure).toHaveTextContent(
      "By clicking 'Accept', you agree to our use of cookies for analytics and personalized content."
    );
    expect(localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY)).toBeNull();
  });

  it('hides when consent is already stored', async () => {
    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, 'accepted');

    render(<CookieConsentBanner />);

    expect(screen.queryByTestId('cookie-consent-banner')).not.toBeInTheDocument();
  });

  it('stores consent and hides when user accepts', async () => {
    const user = userEvent.setup();
    render(<CookieConsentBanner />);

    const accept = await screen.findByRole('button', { name: 'Accept All' });
    await user.click(accept);

    expect(localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY)).toBe('accepted');
    expect(screen.queryByTestId('cookie-consent-banner')).not.toBeInTheDocument();
  });

  it('tracks document clearance until the banner is dismissed', async () => {
    const user = userEvent.setup();
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(180);
    const observe = vi.fn();
    const disconnect = vi.fn();
    let resize = () => {};
    vi.spyOn(globalThis, 'ResizeObserver').mockImplementation(
      class {
        observe = observe;
        unobserve = vi.fn();
        disconnect = disconnect;

        constructor(callback: ResizeObserverCallback) {
          resize = () => callback([], this);
        }
      }
    );
    const root = document.documentElement;
    render(<CookieConsentBanner />);

    const banner = await screen.findByTestId('cookie-consent-banner');
    expect(root).toHaveClass('consent-banner-open');
    expect(root.style.getPropertyValue('--consent-banner-height')).toBe('180px');
    expect(observe).toHaveBeenCalledWith(banner, { box: 'border-box' });

    height.mockReturnValue(224);
    act(resize);
    expect(root.style.getPropertyValue('--consent-banner-height')).toBe('224px');

    await user.click(screen.getByRole('button', { name: 'Necessary Only' }));
    expect(screen.queryByTestId('cookie-consent-banner')).not.toBeInTheDocument();
    expect(root).not.toHaveClass('consent-banner-open');
    expect(root.style.getPropertyValue('--consent-banner-height')).toBe('');
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('applies the same clearance to document padding and scroll padding while open', async () => {
    const root = document.documentElement;
    const style = document.createElement('style');
    style.textContent = bannerCss;
    document.head.append(style);

    try {
      const { unmount } = render(<CookieConsentBanner />);
      await screen.findByTestId('cookie-consent-banner');

      const rootStyle = getComputedStyle(root);
      expect(rootStyle.getPropertyValue('scroll-padding-bottom')).toBe(
        'var(--consent-banner-clearance)'
      );
      expect(getComputedStyle(document.body).paddingBottom).toBe('var(--consent-banner-clearance)');

      unmount();
      expect(root).not.toHaveClass('consent-banner-open');
      expect(root.style.getPropertyValue('--consent-banner-height')).toBe('');
      expect(getComputedStyle(root).getPropertyValue('scroll-padding-bottom')).toBe('');
      expect(getComputedStyle(document.body).paddingBottom).toBe('');
    } finally {
      style.remove();
    }
  });

  it.each([
    '/sq',
    '/mk/login',
    '/sq/login/help',
    '/sq/pricing',
    '/mk/member',
    '/sq/staff/claims',
    '/track/token',
  ])('wears the standard on %s with the same choices', async path => {
    vi.spyOn(navigation, 'usePathname').mockReturnValue(path);
    const user = userEvent.setup();
    render(<CookieConsentBanner />);

    const banner = await screen.findByTestId('cookie-consent-banner');
    expect(banner).toHaveAttribute('data-wp18-theme');
    expect(localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY)).toBeNull();
    expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual([
      'Necessary Only',
      'Accept All',
    ]);

    await user.click(screen.getByRole('button', { name: 'Necessary Only' }));
    expect(localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY)).toBe('necessary');
  });

  it.each([
    [844, 390, '16px', 'consent-banner-beside'],
    [768, 390, '32px', 'consent-banner-below'],
    [640, 360, '32px', 'consent-banner-below'],
    [667, 375, '16px', 'consent-banner-below'],
    [390, 844, '16px', null],
    [1440, 900, '32px', null],
  ])('at %d x %d with %s text the place is %s', async (width, height, fontSize, place) => {
    vi.spyOn(navigation, 'usePathname').mockReturnValue('/de');
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('innerHeight', height);
    const root = document.documentElement;
    root.style.fontSize = fontSize;
    try {
      const { unmount } = render(<CookieConsentBanner />);
      await screen.findByTestId('cookie-consent-banner');
      const places = ['consent-banner-beside', 'consent-banner-below'];
      expect(places.filter(name => root.classList.contains(name))).toEqual(place ? [place] : []);

      unmount();
      expect(root.className).not.toContain('consent-banner');
    } finally {
      root.style.fontSize = '';
      vi.unstubAllGlobals();
    }
  });

  it.each(['/sq/member', '/sq/login/help', '/sq/pricing'])(
    'stays at the bottom on %s at the default viewport',
    async path => {
      vi.spyOn(navigation, 'usePathname').mockReturnValue(path);
      render(<CookieConsentBanner />);
      await screen.findByTestId('cookie-consent-banner');
      const root = document.documentElement;
      expect(root).toHaveClass('consent-banner-open');
      expect(root).not.toHaveClass('consent-banner-beside');
      expect(root).not.toHaveClass('consent-banner-below');
    }
  );

  it.each(['/sq/member', '/mk/staff/claims', '/sq/admin'])(
    'stays at the bottom on a sideways phone on %s, where a bar spans the screen',
    async path => {
      vi.spyOn(navigation, 'usePathname').mockReturnValue(path);
      vi.stubGlobal('innerWidth', 844);
      vi.stubGlobal('innerHeight', 390);
      try {
        render(<CookieConsentBanner />);
        await screen.findByTestId('cookie-consent-banner');
        const root = document.documentElement;
        expect(root).not.toHaveClass('consent-banner-beside');
        expect(root).not.toHaveClass('consent-banner-below');
      } finally {
        vi.unstubAllGlobals();
      }
    }
  );

  it('declares the bottom inset directly on the banner without :has()', () => {
    const bannerRule = bannerCss.match(/(?:^|})\s*\.cookie-consent-banner\s*\{([^}]*)\}/)?.[1];

    expect(bannerCss).not.toContain(':has(');
    expect(bannerRule).toMatch(
      /(?:^|;)\s*bottom:\s*calc\(1rem \+ env\(safe-area-inset-bottom, 0px\)\);/
    );
  });
});
