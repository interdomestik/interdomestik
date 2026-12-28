import { MemberNextStep } from '@/features/member/claims/components/member-next-step';
import { Link } from '@/i18n/routing';
import { formatPilotDateTime } from '@/lib/utils/date';
import { Button, Card, PageHead, Status } from '@interdomestik/ui';
import { ArrowRight, Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { MemberUploadLink } from './member-upload-link';
import styles from './member-upload.module.css';

/** "Received": the reference, the document and the time as the server stored them. */
export function MemberUploadReceived({
  caseHref,
  caseTitle,
  claimId,
  documentName,
  locale,
  receivedAt,
  reference,
  requestId,
}: Readonly<{
  caseHref: string;
  caseTitle: string;
  claimId: string;
  documentName: string;
  locale: string;
  receivedAt: string | null;
  reference: string | null;
  requestId?: string;
}>) {
  const t = useTranslations('claims.memberCase');
  return (
    <div
      className={styles.page}
      data-testid="member-upload-received"
      data-wp18-theme="member"
      data-density="calm"
    >
      <PageHead
        back={{ href: caseHref, label: t('upload.back') }}
        description={caseTitle}
        linkAs={Link}
        status={<Status tone="waiting">{t('turn.office')}</Status>}
        title={t('received.title')}
      />
      <MemberNextStep
        label={t('next.label')}
        facts={[
          { term: t('next.who'), value: t('who.office') },
          { term: t('next.what'), value: t('received.what') },
          { term: t('next.until'), value: t('request.officeHours') },
        ]}
      />
      <Card>
        <dl className={styles.facts}>
          {reference ? (
            <div>
              <dt>{t('received.reference')}</dt>
              <dd className="tabular-nums" data-testid="member-upload-reference">
                {reference}
              </dd>
            </div>
          ) : null}
          <div>
            <dt>{t('upload.document')}</dt>
            <dd data-testid="member-upload-document">{documentName}</dd>
          </div>
          <div>
            <dt>{t('received.at')}</dt>
            <dd data-testid="member-upload-received-at">
              {receivedAt ? (
                <time dateTime={receivedAt}>{formatPilotDateTime(receivedAt, locale, '')}</time>
              ) : (
                t('received.noTime')
              )}
            </dd>
          </div>
        </dl>
      </Card>
      <Button asChild size="xl">
        <Link href={caseHref}>
          {t('received.openCase')}
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
      {requestId ? (
        <MemberUploadLink
          className="h-auto min-h-14 min-w-0 whitespace-normal px-4 py-2 text-center"
          claimId={claimId}
          requestId={requestId}
          size="xl"
          variant="secondary"
        >
          {t('request.addAnother')}
          <Upload aria-hidden="true" className="shrink-0" />
        </MemberUploadLink>
      ) : null}
      <Link className={styles.link} href="/member/documents">
        {t('upload.toDocuments')}
      </Link>
    </div>
  );
}
