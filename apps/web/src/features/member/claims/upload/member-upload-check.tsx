'use client';

import { Link } from '@/i18n/routing';
import { Button, Card, Status } from '@interdomestik/ui';
import { Send } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import type { UploadChoice } from './member-upload-choose';
import styles from './member-upload.module.css';
import type { UploadFailure } from './upload-outcome';

type CheckFailure = Exclude<UploadFailure, { kind: 'badFile' }>;

/** Step 2: everything that will be sent, then one button. A failure stands beside that button. */
export function MemberUploadCheck({
  caseHref,
  caseTitle,
  requestSummary,
  checking,
  choice,
  failure,
  mayBeSaved,
  sending,
  onSend,
}: Readonly<{
  caseHref: string;
  caseTitle: string;
  requestSummary: React.ReactNode;
  /** The answer is missing and is being looked for: nothing is claimed about the document. */
  checking: boolean;
  choice: UploadChoice & { file: File };
  failure: CheckFailure | null;
  /** After a lost answer the document may be with the office: "not sent" would be untrue. */
  mayBeSaved: boolean;
  sending: boolean;
  onSend: () => void;
}>) {
  const t = useTranslations('claims.memberCase.upload');
  const tHelp = useTranslations('claims.memberCase.help');
  const facts = [
    [t('case'), caseTitle],
    [t('document'), t(choice.category === 'legal' ? 'kindLegal' : 'kindEvidence')],
    [t('file'), choice.file.name],
    [t('recipient'), t('office')],
  ];
  return (
    <>
      <Card>
        <dl className={`${styles.facts} ${styles.checkFacts}`} data-testid="member-upload-facts">
          {requestSummary}
          {facts.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {mayBeSaved || sending ? null : <Status tone="attention">{t('unsent')}</Status>}

      {failure ? <FailureNotice caseHref={caseHref} failure={failure} /> : null}

      {failure?.kind === 'refused' ? null : (
        <Button
          type="button"
          size="xl"
          data-testid="member-upload-send"
          loading={sending}
          loadingLabel={checking ? tHelp('checking') : t('sending')}
          onClick={onSend}
        >
          {t(failure ? 'retry' : 'send')}
          <Send aria-hidden="true" />
        </Button>
      )}
      {mayBeSaved || sending ? null : (
        <>
          <Button asChild size="xl" variant="outline">
            <Link href={caseHref}>{t('cancel')}</Link>
          </Button>
          <p className="type-small">{t('unsentHint')}</p>
        </>
      )}
    </>
  );
}

function FailureNotice({
  caseHref,
  failure,
}: Readonly<{ caseHref: string; failure: CheckFailure }>) {
  const t = useTranslations('claims.memberCase.upload');
  const locale = useLocale();
  return (
    <div
      className={styles.notice}
      data-testid={`member-upload-${failure.kind}`}
      data-tone={failure.kind === 'unknown' ? 'attention' : 'failed'}
      role="alert"
    >
      <p>{t(failure.kind)}</p>
      {failure.kind === 'signedOut' || (failure.kind === 'unknown' && failure.signedOut) ? (
        <a className={styles.link} href={`/${locale}/login`} rel="noopener" target="_blank">
          {t('signIn')}
        </a>
      ) : null}
      {failure.kind === 'refused' || failure.kind === 'unknown' ? (
        <Link className={styles.link} href={`${caseHref}#member-claim-detail-evidence`}>
          {t('toDocuments')}
        </Link>
      ) : null}
    </div>
  );
}
