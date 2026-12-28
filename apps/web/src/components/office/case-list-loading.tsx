import { PageHead } from '@interdomestik/ui';

import { CaseListWaiting } from './case-list-state';
import styles from './office-form.module.css';

export function CaseListLoading({
  title,
  loadingLabel,
  testId,
}: Readonly<{ title: string; loadingLabel: string; testId?: string }>) {
  return (
    <div className={styles.loading} data-testid={testId}>
      <PageHead title={title} />
      <CaseListWaiting label={loadingLabel} />
    </div>
  );
}
