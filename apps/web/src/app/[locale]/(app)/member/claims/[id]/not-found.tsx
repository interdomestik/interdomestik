import { StateScreen } from '@/components/state-screen';
import { routeLocale } from '@/i18n/route-locale';
import { Link } from '@/i18n/routing';
import { Button } from '@interdomestik/ui';
import { SearchX } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

/**
 * Missing or inaccessible member case (the page's existing notFound()). It renders inside the
 * member shell, which already owns the <main> landmark, so it keeps the locale not-found markers
 * and the generic copy without a second <main>, and recovers to the member case list instead of
 * the public home. It takes no props: nothing here may name or imply a case. The section is named
 * directly (no fixed id), so fallbacks React keeps alive side by side never share a DOM id.
 */
export default async function MemberClaimNotFound(): Promise<React.JSX.Element> {
  const locale = await routeLocale();
  const [t, tContinuity] = await Promise.all([
    getTranslations({ locale, namespace: 'common.notFound' }),
    getTranslations({ locale, namespace: 'claims.detail.continuity' }),
  ]);
  return (
    <StateScreen
      kind="empty"
      icon={<SearchX />}
      title={t('title')}
      description={t('description')}
      as="section"
      testId="not-found-page"
      notFoundScope="locale-not-found"
    >
      <Button asChild>
        <Link href="/member/claims" locale={locale}>
          {tContinuity('backToCases')}
        </Link>
      </Button>
    </StateScreen>
  );
}
