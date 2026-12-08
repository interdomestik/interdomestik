import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { useTranslations } from 'next-intl';

import styles from './information-request-documents.module.css';

export function InformationRequestEvidenceReceipt({
  evidence,
  submittedAtLabel,
}: Readonly<{
  evidence: PublicInformationRequest['evidence'][number];
  submittedAtLabel: string;
}>) {
  const t = useTranslations('claims.informationRequests');

  return (
    <div className={styles.receiptIdentity}>
      <p className="font-semibold">{evidence.documentName}</p>
      <p className={styles.receiptStatus}>
        {evidence.acknowledgedAt ? t('acknowledged') : t('submitted')}
      </p>
      <p className={styles.receiptDate}>
        {t('receiptSubmittedAt')} <time dateTime={evidence.submittedAt}>{submittedAtLabel}</time>
      </p>
    </div>
  );
}
