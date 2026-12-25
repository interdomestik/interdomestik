import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import {
  OfficeDeadline,
  RequestedDocument,
} from '@/features/member/claims/components/member-case-turn-box';
import { MemberNextStep } from '@/features/member/claims/components/member-next-step';
import { Link } from '@/i18n/routing';
import { requireAdmittedMember } from '@/lib/privacy/require-member-acceptance';
import { isAgent } from '@/lib/roles.core';
import { claimDocuments, claims, desc, eq } from '@interdomestik/database';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { getMemberPendingInformationRequest } from '@interdomestik/domain-claims';
import { Button, PageHead, StateBlock } from '@interdomestik/ui';
import * as Sentry from '@sentry/nextjs';
import { and } from 'drizzle-orm';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { MemberCaseDocuments, type MemberDocumentItem } from './_member-case-documents';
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
  const { tenantId } = readTenantAuthority(authority);

  const [t, tDocs, tNav] = await Promise.all([
    getTranslations('claims.memberCase'),
    getTranslations('documents'),
    getTranslations('dashboard.member_assistance.bottomNav'),
  ]);

  const userClaims = await withTenantAuthority(authority, tx =>
    tx
      .select({
        id: claims.id,
        title: claims.title,
      })
      .from(claims)
      .where(and(eq(claims.userId, session.user.id), eq(claims.tenantId, tenantId)))
      .orderBy(desc(claims.createdAt))
  );

  const documents = await withTenantAuthority(authority, tx =>
    tx
      .select({
        id: claimDocuments.id,
        name: claimDocuments.name,
        claimId: claimDocuments.claimId,
        createdAt: claimDocuments.createdAt,
        uploadedBy: claimDocuments.uploadedBy,
      })
      .from(claimDocuments)
      .leftJoin(claims, eq(claimDocuments.claimId, claims.id))
      .where(
        and(
          eq(claims.userId, session.user.id),
          eq(claims.tenantId, tenantId),
          eq(claimDocuments.tenantId, tenantId)
        )
      )
      .orderBy(desc(claimDocuments.createdAt))
  );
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

  const documentsByClaim = new Map<string, MemberDocumentItem[]>();
  for (const document of documents) {
    const list = documentsByClaim.get(document.claimId) ?? [];
    list.push({
      id: document.id,
      name: document.name,
      storedAt: document.createdAt?.toISOString() ?? null,
      sentByMember: document.uploadedBy === session.user.id,
    });
    documentsByClaim.set(document.claimId, list);
  }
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

      {userClaims.length === 0 ? (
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
          {userClaims.map(claim => (
            <MemberCaseDocuments
              key={claim.id}
              claimId={claim.id}
              title={claim.title}
              documents={documentsByClaim.get(claim.id) ?? []}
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
