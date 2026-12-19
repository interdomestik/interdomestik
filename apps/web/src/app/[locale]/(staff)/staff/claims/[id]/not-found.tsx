import { getSessionSafe } from '@/components/shell/session';
import { authorizeStaffClaimPage } from '@/features/staff/claims/server/authorize-staff-claim-page';
import { Link } from '@/i18n/routing';
import { getLocale, getTranslations } from 'next-intl/server';

/**
 * The claims queue's own gates for this session: its role check (staff or branch manager) and the
 * staff claim reader its session authority grants (a branch manager needs a branch). Any failure
 * to decide offers no link.
 */
async function claimsQueueAdmitsSession(): Promise<boolean> {
  try {
    const session = await getSessionSafe('StaffClaimNotFound');
    if (!session) return false;
    if (session.user.role !== 'staff' && session.user.role !== 'branch_manager') return false;
    return (await authorizeStaffClaimPage(session.user)) !== null;
  } catch {
    return false;
  }
}

/**
 * Missing or inaccessible staff case (the page's existing notFound() for a wrong role, a missing
 * authority, or a case outside the reader's scope). It renders inside the staff shell, which only
 * users the staff layout admitted reach (a layout refusal bubbles past this segment), and which
 * already owns the <main> landmark. It keeps the generic locale not-found copy and markers, and
 * recovers to the claims queue only when the queue's own gates admit this session (otherwise it
 * offers no link rather than a second not-found). It takes no props and the link depends only on
 * the viewer, never the case: nothing here may name or imply a case.
 */
export default async function StaffClaimNotFound(): Promise<React.JSX.Element> {
  const locale = await getLocale();
  const [t, tClaims, queueOpens] = await Promise.all([
    getTranslations('common.notFound'),
    getTranslations('agent-claims.claims'),
    claimsQueueAdmitsSession(),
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
      {queueOpens ? (
        <Link
          href="/staff/claims"
          locale={locale}
          className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 py-3 font-medium text-primary-foreground [overflow-wrap:anywhere] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
        >
          {tClaims('claims_queue')}
        </Link>
      ) : null}
    </section>
  );
}
