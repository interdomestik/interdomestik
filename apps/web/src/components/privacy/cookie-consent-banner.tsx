'use client';

import { setCookieConsent, useCookieConsent } from '@/lib/cookie-consent';
import { Button } from '@interdomestik/ui/components/button';
import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { useLayoutEffect, useRef } from 'react';
import './cookie-consent-banner.css';

// The public home and the sign-in page wear the approved WP-18 design; every other page keeps the
// product look until its own screen moves.
const NEW_DESIGN_PATH = /^\/[a-z]{2}(?:\/login)?\/?$/;

// On a screen too short for a box at the bottom, the box stands beside the page only when the page
// keeps enough room for the reader's text size. Otherwise it goes below the page.
const SHORT_SCREEN_PX = 500;
const BESIDE_FROM_REM = 48;

function placeBox(root: HTMLElement, isNewDesign: boolean) {
  const isShort = innerHeight <= SHORT_SCREEN_PX && innerWidth > innerHeight;
  const hasRoom =
    innerWidth >= BESIDE_FROM_REM * Number.parseFloat(getComputedStyle(root).fontSize);
  root.classList.toggle('consent-banner-beside', isNewDesign && isShort && hasRoom);
  root.classList.toggle('consent-banner-below', isNewDesign && isShort && !hasRoom);
}

const BOX = 'cookie-consent-banner fixed left-4 right-4 z-50 border border-border p-4 shadow-lg';
const LOOK = {
  product: {
    box: `${BOX} rounded-xl bg-background/95 backdrop-blur sm:left-auto sm:max-w-xl`,
    actions: 'mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end',
    text: 'text-sm text-muted-foreground',
    details: 'text-xs text-muted-foreground',
  },
  // Equal buttons side by side, or one below the other when a label needs the width.
  wp18: {
    box: `${BOX} rounded-panel bg-card [overflow-wrap:anywhere] sm:left-auto sm:max-w-xl sm:p-5 xl:max-w-[23rem]`,
    actions: 'mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2',
    text: 'type-small',
    details: 'type-small',
  },
};

export function CookieConsentBanner() {
  const { consent, ready } = useCookieConsent();
  // The path is read only once the box shows, so no server render depends on it.
  return ready && !consent ? <ConsentBox /> : null;
}

function ConsentBox() {
  const t = useTranslations('common.cookie_consent');
  const isNewDesign = NEW_DESIGN_PATH.test(usePathname() ?? '');
  const look = isNewDesign ? LOOK.wp18 : LOOK.product;
  const bannerRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const banner = bannerRef.current;
    if (!banner) return;

    const root = document.documentElement;
    const updateHeight = () => {
      root.style.setProperty('--consent-banner-height', `${banner.offsetHeight}px`);
    };
    const place = () => placeBox(root, isNewDesign);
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
    // The heading changes size with the reader's text size even while the box itself does not.
    if (banner.firstElementChild) observer.observe(banner.firstElementChild);
    window.addEventListener('resize', place);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', place);
      root.classList.remove('consent-banner-open', 'consent-banner-beside', 'consent-banner-below');
      root.style.removeProperty('--consent-banner-height');
    };
  }, [isNewDesign]);

  const handleDecision = (value: 'accepted' | 'necessary') => {
    setCookieConsent(value);
  };

  return (
    <section
      ref={bannerRef}
      data-testid="cookie-consent-banner"
      data-wp18-theme={isNewDesign ? 'consent' : undefined}
      className={look.box}
      aria-live="polite"
    >
      <h2 className="text-base font-semibold text-foreground">{t('title')}</h2>
      <p className={`mt-2 ${look.text}`}>{t('description')}</p>
      <p className={`mt-1 ${look.details}`}>{t('details')}</p>
      <div className={look.actions}>
        <Button
          variant="outline"
          data-testid="cookie-consent-decline"
          onClick={() => handleDecision('necessary')}
        >
          {t('decline')}
        </Button>
        <Button data-testid="cookie-consent-accept" onClick={() => handleDecision('accepted')}>
          {t('accept')}
        </Button>
      </div>
    </section>
  );
}
