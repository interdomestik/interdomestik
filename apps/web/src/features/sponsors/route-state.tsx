'use client';

import { StateScreen } from '@/components/state-screen';
import { Link, usePathname } from '@/i18n/routing';
import { Button } from '@interdomestik/ui';
import { SearchX } from 'lucide-react';
import { useTranslations } from 'next-intl';

/** The sponsor list of the portal the reader is in; none on the list itself. */
function useSponsorList(): string | null {
  const pathname = usePathname();
  const list = /^\/(?:staff|agent|admin)\/sponsors(?=\/.)/u.exec(pathname ?? '');
  return list ? list[0] : null;
}

export function SponsorError({ reset }: Readonly<{ reset: () => void }>): React.JSX.Element {
  const t = useTranslations('sponsors');
  const tError = useTranslations('common.portalError');
  const list = useSponsorList();
  return (
    <StateScreen kind="error" title={tError('title')} description={t('errors.unavailable')}>
      <Button onClick={reset}>{t('retry')}</Button>
      {list ? (
        <Button asChild variant="outline">
          <Link href={list}>{t('backToSponsors')}</Link>
        </Button>
      ) : null}
    </StateScreen>
  );
}

export function SponsorNotFound(): React.JSX.Element {
  const t = useTranslations('sponsors');
  const tNotFound = useTranslations('common.notFound');
  const list = useSponsorList();
  return (
    <StateScreen
      kind="empty"
      icon={<SearchX />}
      title={tNotFound('title')}
      description={t('errors.not_found')}
    >
      {list ? (
        <Button asChild>
          <Link href={list}>{t('backToSponsors')}</Link>
        </Button>
      ) : null}
    </StateScreen>
  );
}
