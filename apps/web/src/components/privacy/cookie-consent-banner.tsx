'use client';

import { setCookieConsent, useCookieConsent } from '@/lib/cookie-consent';
import { Button } from '@interdomestik/ui/components/button';
import { useTranslations } from 'next-intl';
import { useLayoutEffect, useRef } from 'react';
import './cookie-consent-banner.css';

export function CookieConsentBanner() {
  const t = useTranslations('common.cookie_consent');
  const { consent, ready } = useCookieConsent();
  const bannerRef = useRef<HTMLElement>(null);
  const visible = ready && !consent;

  useLayoutEffect(() => {
    const banner = bannerRef.current;
    if (!visible || !banner) return;

    const root = document.documentElement;
    const updateHeight = () => {
      root.style.setProperty('--consent-banner-height', `${banner.offsetHeight}px`);
    };
    updateHeight();
    root.classList.add('consent-banner-open');
    const observer = new ResizeObserver(updateHeight);
    observer.observe(banner, { box: 'border-box' });

    return () => {
      observer.disconnect();
      root.classList.remove('consent-banner-open');
      root.style.removeProperty('--consent-banner-height');
    };
  }, [visible]);

  if (!visible) return null;

  const handleDecision = (value: 'accepted' | 'necessary') => {
    setCookieConsent(value);
  };

  return (
    <section
      ref={bannerRef}
      data-testid="cookie-consent-banner"
      className="cookie-consent-banner fixed left-4 right-4 z-50 rounded-xl border border-border bg-background/95 p-4 shadow-lg backdrop-blur sm:left-auto sm:max-w-xl"
      aria-live="polite"
    >
      <h2 className="text-base font-semibold text-foreground">{t('title')}</h2>
      <p className="mt-2 text-sm text-muted-foreground">{t('description')}</p>
      <p className="mt-1 text-xs text-muted-foreground">{t('details')}</p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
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
