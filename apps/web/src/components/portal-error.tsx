'use client';

import { Button } from '@interdomestik/ui';
import { useLocale } from 'next-intl';
import { useEffect } from 'react';
import { getPortalErrorCopy } from './portal-error-copy';
import { StateScreen } from './state-screen';

export type PortalErrorProps = Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
  retry?: () => void;
  testId?: string;
  /** Locale-relative recovery destination; defaults to the locale home. */
  homePath?: '/member';
  /** The error replaced the frame of the page, so the screen brings its own bar. */
  standsAlone?: boolean;
}>;

export function PortalError({
  error,
  reset,
  retry = reset,
  testId,
  homePath,
  standsAlone,
}: PortalErrorProps) {
  const locale = useLocale();
  const copy = getPortalErrorCopy(locale);
  useEffect(() => {
    console.error('Portal page could not be loaded', { digest: error.digest });
  }, [error]);

  return (
    <StateScreen
      kind="error"
      title={copy.title}
      description={copy.description}
      homeHref={standsAlone ? `/${locale}` : undefined}
      as={standsAlone ? 'main' : 'div'}
      testId={testId}
    >
      <Button type="button" onClick={retry}>
        {copy.retry}
      </Button>
      <Button asChild variant="outline">
        <a href={`/${locale}${homePath ?? ''}`}>{copy.home}</a>
      </Button>
    </StateScreen>
  );
}
