import { OFFICE_FORM } from '@/components/office/office-form';
import {
  auditLogReturnHref,
  type AuditLogSearchInput,
} from '@/features/admin/audit-log/components/audit-log-query';
import { LeadDuplicatesLink } from '@/features/admin/lead-duplicates/components/LeadDuplicatesLink';
import { LeadDuplicatesPage } from '@/features/admin/lead-duplicates/components/LeadDuplicatesPage';
import VerificationOpsCenterPage from '@/features/admin/verification/components/v2/VerificationOpsCenterPage';
import { Link } from '@/i18n/routing';
import { getTranslations, setRequestLocale } from 'next-intl/server';

type Props = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<
    AuditLogSearchInput & {
      view?: string;
      query?: string;
      state?: string;
      selected?: string;
      audit?: string | string[];
    }
  >;
}>;

export default async function AdminLeadsPage({
  params,
  searchParams,
}: Props): Promise<React.JSX.Element> {
  const { locale } = await params;
  setRequestLocale(locale);

  const search = await searchParams;
  const { view, state } = search;
  if (view === 'duplicates') {
    return (
      <LeadDuplicatesPage locale={locale} state={state === 'resolved' ? 'resolved' : 'pending'} />
    );
  }
  const auditHref = auditLogReturnHref(search);
  const auditCopy = auditHref
    ? await getTranslations({ locale, namespace: 'admin.auditLog' })
    : null;
  return (
    <div {...OFFICE_FORM} className="grid min-w-0 gap-4">
      {auditHref && auditCopy && (
        <Link
          href={auditHref}
          prefetch={false}
          className="inline-flex min-h-11 w-fit items-center font-medium text-primary underline"
          data-testid="verification-audit-return"
        >
          {auditCopy('title')}
        </Link>
      )}
      <LeadDuplicatesLink locale={locale} />
      <VerificationOpsCenterPage locale={locale} searchParams={searchParams} />
    </div>
  );
}
