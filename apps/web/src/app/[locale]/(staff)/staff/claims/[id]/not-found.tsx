import { getSessionSafe } from '@/components/shell/session';
import { StateScreen } from '@/components/state-screen';
import { authorizeStaffClaimPage } from '@/features/staff/claims/server/authorize-staff-claim-page';
import { routeLocale } from '@/i18n/route-locale';
import { Link } from '@/i18n/routing';
import { Button } from '@interdomestik/ui';
import { SearchX } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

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
  const locale = await routeLocale();
  const [t, tClaims, queueOpens] = await Promise.all([
    getTranslations({ locale, namespace: 'common.notFound' }),
    getTranslations({ locale, namespace: 'agent-claims.claims' }),
    claimsQueueAdmitsSession(),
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
      {queueOpens ? (
        <Button asChild>
          <Link href="/staff/claims" locale={locale}>
            {tClaims('claims_queue')}
          </Link>
        </Button>
      ) : null}
    </StateScreen>
  );
}
