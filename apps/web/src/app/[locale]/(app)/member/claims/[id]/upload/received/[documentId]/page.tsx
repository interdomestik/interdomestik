import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { memberCaseHref } from '@/components/dashboard/member-case-href';
import { getMemberClaimDetail } from '@/features/claims/tracking/server/getMemberClaimDetail';
import { MemberUploadReceived } from '@/features/member/claims/upload/member-upload-received';
import { MemberUploadUnread } from '@/features/member/claims/upload/member-upload-unread';
import { requireMemberAcceptancePage } from '@/lib/privacy/require-member-acceptance';
import * as Sentry from '@sentry/nextjs';
import { setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';

type Props = Readonly<{ params: Promise<{ locale: string; id: string; documentId: string }> }>;

/**
 * The confirmation of one document. It shows only what the server has stored for this member, so
 * it can be opened again and never appears for a document that did not arrive.
 */
export default async function MemberUploadReceivedPage({ params }: Props) {
  const { id, documentId, locale } = await params;
  setRequestLocale(locale);
  const admission = await requireMemberAcceptancePage();
  if (!admission.ok) return <MemberAcceptanceStep locale={locale} refusal={admission} />;
  const caseHref = memberCaseHref(id);
  if (!caseHref) return notFound();

  const read = await getMemberClaimDetail(id).then(
    claim => ({ ok: true as const, claim }),
    (error: unknown) => {
      Sentry.captureException(error);
      return { ok: false as const };
    }
  );
  if (!read.ok) return <MemberUploadUnread caseHref={caseHref} />;

  const document = read.claim?.documents.find(item => item.id === documentId && item.sentByViewer);
  if (!read.claim || !document) return notFound();
  return (
    <MemberUploadReceived
      caseHref={caseHref}
      caseTitle={read.claim.title}
      documentName={document.name}
      locale={locale}
      receivedAt={document.storedAt?.toISOString() ?? null}
      reference={read.claim.reference}
    />
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
