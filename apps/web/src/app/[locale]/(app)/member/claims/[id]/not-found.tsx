import { Link } from '@/i18n/routing';
import { getLocale, getTranslations } from 'next-intl/server';

/**
 * Missing or inaccessible member case (the page's existing notFound()). It renders inside the
 * member shell, which already owns the <main> landmark, so it keeps the locale not-found markers
 * and the generic copy without a second <main>, and recovers to the member case list instead of
 * the public home. It takes no props: nothing here may name or imply a case. The section is named
 * directly (no fixed id), so fallbacks React keeps alive side by side never share a DOM id.
 */
export default async function MemberClaimNotFound(): Promise<React.JSX.Element> {
  const locale = await getLocale();
  const [t, tContinuity] = await Promise.all([
    getTranslations('common.notFound'),
    getTranslations('claims.detail.continuity'),
  ]);
  return (
    <section
      data-testid="not-found-page"
      data-not-found-scope="locale-not-found"
      aria-label={t('title')}
      className="flex min-h-[50vh] flex-col items-center justify-center gap-5 px-6 py-16 text-center"
    >
      <p className="text-sm font-semibold tracking-widest text-primary">Interdomestik · 404</p>
      <h1 className="text-3xl font-bold tracking-tight">{t('title')}</h1>
      <p className="max-w-md text-muted-foreground">{t('description')}</p>
      <Link
        href="/member/claims"
        locale={locale}
        className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 py-3 font-medium text-primary-foreground [overflow-wrap:anywhere] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
      >
        {tContinuity('backToCases')}
      </Link>
    </section>
  );
}
