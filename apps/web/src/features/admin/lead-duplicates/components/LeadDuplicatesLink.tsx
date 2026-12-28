import { auth } from '@/lib/auth';
import { Link } from '@/i18n/routing';
import { getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';

import { canReviewLeadDuplicates } from '../server/review-scope';

/** The entry to duplicate review from the verification page, shown only to duplicate reviewers. */
export async function LeadDuplicatesLink({
  locale,
}: Readonly<{
  locale: string;
}>): Promise<React.JSX.Element | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session || !canReviewLeadDuplicates(session.user.role)) return null;
  const t = await getTranslations({ locale, namespace: 'admin.leads.duplicates' });

  return (
    <Link
      href="/admin/leads?view=duplicates"
      data-testid="lead-duplicates-link"
      className="-my-3 inline-flex min-h-11 items-center justify-self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
    >
      {t('tab')}
    </Link>
  );
}
