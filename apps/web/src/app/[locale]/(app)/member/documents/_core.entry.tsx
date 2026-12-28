import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { ReadFailedRetry } from '@/components/shared/read-failed-retry';
import { MemberPendingDocument } from '@/features/member/claims/components/member-pending-document';
import { Link } from '@/i18n/routing';
import { requireAdmittedMember } from '@/lib/privacy/require-member-acceptance';
import { isAgent } from '@/lib/roles.core';
import { getMemberPendingInformationRequest } from '@interdomestik/domain-claims';
import { getMemberCaseDocuments } from '@interdomestik/domain-documents/member-case-documents';
import { Button, PageHead, StateBlock } from '@interdomestik/ui';
import * as Sentry from '@sentry/nextjs';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { MemberCaseDocuments } from './_member-case-documents';
import styles from './member-documents.module.css';

import { resolveMemberNewCaseEntry } from '../claims/new-case-entry.server';

export default async function DocumentsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admission = await requireAdmittedMember();
  if (!admission.ok) return <MemberAcceptanceStep locale={locale} refusal={admission} />;
  const { authority, session } = admission.authorized;
  if (isAgent(session.user.role)) notFound();

  const [t, tDocs, tNav] = await Promise.all([
    getTranslations('claims.memberCase'),
    getTranslations('documents'),
    getTranslations('dashboard.member_assistance.bottomNav'),
  ]);

  const cases = await getMemberCaseDocuments(authority).catch((error: unknown) => {
    Sentry.captureException(error);
    return undefined;
  });
  if (cases === null) notFound();
  const pending = await getMemberPendingInformationRequest(authority).catch((error: unknown) => {
    Sentry.captureException(error);
    return undefined;
  });
  const newCase = cases?.length === 0 && !pending ? await resolveMemberNewCaseEntry() : null;
  const tError = await getTranslations('common.portalError');
  const tGate = await getTranslations('claims.gate');

  return (
    <div
      className={styles.page}
      data-testid="member-documents-page-ready"
      data-wp18-theme="member"
      data-density="calm"
    >
      <PageHead
        back={{ href: '/member', label: tNav('home') }}
        description={t('documents.subtitle')}
        linkAs={Link}
        title={tDocs('title')}
      />

      {pending && (
        <MemberPendingDocument
          claimId={pending.claimId}
          request={pending}
          testId="member-documents-turn"
        />
      )}
      {pending === undefined && (
        <ReadFailedRetry
          message={t('request.unread')}
          retryLabel={tError('retry')}
          testId="member-documents-turn-unread"
        />
      )}
      {pending === null && Boolean(cases?.length) && (
        <p className="type-small" data-testid="member-documents-nothing-asked">
          {t('documents.nothingAsked')}
        </p>
      )}
      {cases === undefined && (
        <ReadFailedRetry
          message={tError('description')}
          retryLabel={tError('retry')}
          testId="member-documents-read-failed"
        />
      )}
      {newCase && (
        <div data-testid="member-documents-empty-state">
          <StateBlock
            kind="empty"
            title={t('documents.noCase')}
            description={t('documents.noCaseHint')}
            action={
              <Button asChild size="xl" data-testid="member-documents-create-claim">
                <Link href={newCase.href}>
                  {newCase.kind === 'membership' ? tGate('view_plans') : t('documents.startCase')}
                </Link>
              </Button>
            }
          />
        </div>
      )}
      {cases?.map(claim => (
        <MemberCaseDocuments
          key={claim.id}
          claimId={claim.id}
          title={claim.title}
          documents={claim.documents}
        />
      ))}
    </div>
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
