import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import {
  OfficeDeadline,
  RequestedDocument,
} from '@/features/member/claims/components/member-case-turn-box';
import { MemberNextStep } from '@/features/member/claims/components/member-next-step';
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

type PendingRead =
  | { ok: true; request: Awaited<ReturnType<typeof getMemberPendingInformationRequest>> }
  | { ok: false };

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

  const cases = await getMemberCaseDocuments(authority);
  if (!cases) notFound();
  // A failed read of the requests never hides the documents and never reads as "nothing asked".
  const pending = await getMemberPendingInformationRequest(authority).then<
    PendingRead,
    PendingRead
  >(
    request => ({ ok: true, request }),
    (error: unknown) => {
      Sentry.captureException(error);
      return { ok: false };
    }
  );

  const request = pending.ok ? pending.request : null;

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

      {cases.length === 0 ? (
        <div data-testid="member-documents-empty-state">
          <StateBlock
            kind="empty"
            title={t('documents.noCase')}
            description={t('documents.noCaseHint')}
            action={
              <Button asChild size="xl" data-testid="member-documents-create-claim">
                <Link href="/member/claims/new">{t('documents.startCase')}</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <DocumentsTurn pending={pending} t={t} />
          {cases.map(claim => (
            <MemberCaseDocuments
              key={claim.id}
              claimId={claim.id}
              title={claim.title}
              documents={claim.documents}
              requestId={request?.claimId === claim.id ? request.requestId : undefined}
            />
          ))}
        </>
      )}
    </div>
  );
}

function DocumentsTurn({
  pending,
  t,
}: Readonly<{ pending: PendingRead; t: (key: string) => string }>) {
  if (pending.ok && !pending.request) {
    return (
      <p className="type-small" data-testid="member-documents-nothing-asked">
        {t('documents.nothingAsked')}
      </p>
    );
  }
  const request = pending.ok ? pending.request : null;
  return (
    <MemberNextStep
      label={t('next.label')}
      testId={request ? 'member-documents-turn' : 'member-documents-turn-unread'}
      facts={[
        { term: t('next.who'), value: t(request ? 'who.you' : 'who.unknown') },
        {
          term: t('next.what'),
          value: request ? <RequestedDocument request={request} /> : t('request.unread'),
        },
        {
          term: t('next.until'),
          value: request ? <OfficeDeadline dueAt={request.dueAt} /> : t('request.unreadUntil'),
        },
      ]}
    />
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
