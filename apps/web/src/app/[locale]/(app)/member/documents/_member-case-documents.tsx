'use client';

import { MemberEvidenceDownloadButton } from '@/features/member/claims/components/member-evidence-download-button';
import { Link } from '@/i18n/routing';
import { STATIC_CHILD_SEGMENTS, toLinkPathSegment } from '@/lib/link-path-segment';
import { formatPilotDate } from '@/lib/utils/date';
import type { MemberCaseDocuments as CaseDocuments } from '@interdomestik/domain-documents/member-case-documents';
import { Button, Card, Status } from '@interdomestik/ui';
import { FileText } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import styles from './member-documents.module.css';

type MemberDocumentItem = CaseDocuments['documents'][number];

/** One case of the member with its documents and the way to add one. */
export function MemberCaseDocuments({
  claimId,
  title,
  documents,
}: Readonly<{
  claimId: string;
  title: string | null;
  documents: readonly MemberDocumentItem[];
}>) {
  const t = useTranslations('claims.memberCase');
  const caseSegment = toLinkPathSegment(claimId, STATIC_CHILD_SEGMENTS.memberClaims);
  return (
    <section
      aria-labelledby={`member-documents-title-${claimId}`}
      className={styles.case}
      data-testid={`member-documents-claim-${claimId}`}
    >
      <div className={styles.caseHead}>
        <h2 id={`member-documents-title-${claimId}`}>{title || t('documents.caseFallback')}</h2>
        {caseSegment ? (
          <Link className={styles.caseLink} href={`/member/claims/${caseSegment}`}>
            {t('documents.openCase')}
          </Link>
        ) : null}
      </div>
      <Card>
        {documents.length > 0 ? (
          <ul className={styles.list}>
            {documents.map(document => (
              <DocumentRow key={document.id} document={document} />
            ))}
          </ul>
        ) : (
          <p className={styles.none}>{t('documents.none')}</p>
        )}
      </Card>
    </section>
  );
}

function DocumentRow({ document }: Readonly<{ document: MemberDocumentItem }>) {
  const t = useTranslations('claims.memberCase.documents');
  const locale = useLocale();
  const nameId = `document-name-${document.id}`;
  return (
    <li className={styles.row} data-testid="member-document-row">
      <span data-slot="tile" aria-hidden="true" className="size-8 shrink-0">
        <FileText />
      </span>
      <div className={styles.text}>
        <p id={nameId} className={styles.name}>
          {document.name}
        </p>
        {document.storedAt ? (
          <p className="type-small">
            <time dateTime={document.storedAt}>
              {formatPilotDate(document.storedAt, locale, '')}
            </time>
          </p>
        ) : null}
      </div>
      {document.sentByMember ? <Status tone="done">{t('received')}</Status> : null}
      <div className={styles.rowActions}>
        <Button asChild size="sm" variant="outline" className="min-h-11 min-w-11 px-2">
          <a
            aria-describedby={nameId}
            href={`/api/documents/${encodeURIComponent(document.id)}/download?disposition=inline`}
            rel="noopener noreferrer"
            target="_blank"
          >
            {t('view')}
          </a>
        </Button>
        <MemberEvidenceDownloadButton documentId={document.id} documentName={document.name} />
      </div>
    </li>
  );
}
