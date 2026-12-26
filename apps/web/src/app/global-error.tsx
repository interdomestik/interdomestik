'use client';

import { Button } from '@interdomestik/ui';
import '@interdomestik/ui/globals.css';
import './fonts/onest.css';
import { useLogger } from 'next-axiom';
import { useEffect, useSyncExternalStore } from 'react';
import { StateScreen } from '@/components/state-screen';
import { errorLocale, getPortalErrorCopy } from '@/components/portal-error-copy';
import { DEFAULT_LOCALE } from '@/i18n/locales';
import type { PortalErrorProps } from '@/components/portal-error';

const subscribe = () => () => undefined;
const serverLocale = () => DEFAULT_LOCALE;
const browserLocale = () => errorLocale(globalThis.location?.pathname.split('/')[1]);

export default function GlobalError({ error, reset, retry = reset }: PortalErrorProps) {
  const locale = useSyncExternalStore(subscribe, browserLocale, serverLocale);
  const copy = getPortalErrorCopy(locale);
  const log = useLogger();

  useEffect(() => {
    log.error('Global Error Boundary', {
      digest: error.digest,
    });
  }, [error, log]);
  return (
    <html lang={locale} suppressHydrationWarning>
      <body className="antialiased" suppressHydrationWarning>
        <StateScreen
          kind="error"
          title={copy.title}
          description={copy.description}
          homeHref={`/${locale}`}
          as="main"
        >
          <Button onClick={retry}>{copy.retry}</Button>
          <Button asChild variant="outline">
            <a href={`/${locale}`}>{copy.home}</a>
          </Button>
        </StateScreen>
      </body>
    </html>
  );
}
