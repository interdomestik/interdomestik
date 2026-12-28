'use client';

import { setCookieConsent, useCookieConsent } from '@/lib/cookie-consent';
import { Button } from '@interdomestik/ui/components/button';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { useLayoutEffect, useRef } from 'react';
import './cookie-consent-banner.css';

// A signed-in page has its own fixed bar over the whole width, so there the box stays at the bottom.
const SIGNED_IN_PATH = /^\/[a-z]{2}\/(?:member|agent|staff|admin)(?:\/|$)/;

// On a screen too short for a box at the bottom, the box stands beside the page only when the page
// keeps enough room for the reader's text size. Otherwise it goes below the page.
const SHORT_SCREEN_PX = 500;
const BESIDE_FROM_REM = 48;

function placeBox(root: HTMLElement, mayMove: boolean) {
  const isShort = mayMove && innerHeight <= SHORT_SCREEN_PX && innerWidth > innerHeight;
  const hasRoom =
    innerWidth >= BESIDE_FROM_REM * Number.parseFloat(getComputedStyle(root).fontSize);
  root.classList.toggle('consent-banner-beside', isShort && hasRoom);
  root.classList.toggle('consent-banner-below', isShort && !hasRoom);
}

const BOX =
  'cookie-consent-banner fixed left-4 right-4 z-50 rounded-panel border border-border bg-card p-2 shadow-lg [overflow-wrap:anywhere] sm:left-auto sm:w-[22rem] sm:max-w-[calc(100%-2rem)]';
const CHOICE = 'cookie-consent-choice h-auto min-h-11 whitespace-normal px-2 text-center';

export function CookieConsentBanner() {
  const { consent, ready } = useCookieConsent();
  // The path is read only once the box shows, so no server render depends on it.
  return ready && !consent ? <ConsentBox /> : null;
}

function ConsentBox() {
  const t = useTranslations('common.cookie_consent');
  const mayMove = !SIGNED_IN_PATH.test(usePathname() ?? '');
  const bannerRef = useRef<HTMLElement>(null);
  const summaryRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const banner = bannerRef.current;
    if (!banner) return;

    const root = document.documentElement;
    const updateHeight = () => {
      root.style.setProperty('--consent-banner-height', `${banner.offsetHeight}px`);
    };
    const place = () => placeBox(root, mayMove);
    let frame = 0;
    place();
    updateHeight();
    root.classList.add('consent-banner-open');
    const observer = new ResizeObserver(() => {
      updateHeight();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    });
    observer.observe(banner, { box: 'border-box' });
    // The summary can change size with the reader's text while the box is height-limited.
    if (summaryRef.current) observer.observe(summaryRef.current);
    window.addEventListener('resize', place);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', place);
      root.classList.remove('consent-banner-open', 'consent-banner-beside', 'consent-banner-below');
      root.style.removeProperty('--consent-banner-height');
    };
  }, [mayMove]);

  const handleDecision = (value: 'accepted' | 'necessary') => {
    setCookieConsent(value);
  };

  return (
    <section
      ref={bannerRef}
      data-testid="cookie-consent-banner"
      data-wp18-theme="consent"
      className={BOX}
      aria-live="polite"
    >
      <details className="group open:pb-2">
        <summary
          ref={summaryRef}
          className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm text-foreground [&::-webkit-details-marker]:hidden"
        >
          <h2 className="text-sm font-semibold">{t('title')}</h2>
          <ChevronDown
            size={18}
            aria-hidden="true"
            className="ms-auto shrink-0 text-primary group-open:rotate-180"
          />
        </summary>
        <p className="type-small mt-2">{t('description')}</p>
        <p className="type-small mt-1">{t('details')}</p>
      </details>
      <div className="cookie-consent-choices">
        <Button
          variant="outline"
          className={CHOICE}
          data-testid="cookie-consent-decline"
          onClick={() => handleDecision('necessary')}
        >
          {t('decline')}
        </Button>
        <Button
          variant="outline"
          className={CHOICE}
          data-testid="cookie-consent-accept"
          onClick={() => handleDecision('accepted')}
        >
          {t('accept')}
        </Button>
      </div>
    </section>
  );
}
