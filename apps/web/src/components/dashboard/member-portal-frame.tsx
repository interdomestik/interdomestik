import type { ReactNode } from 'react';

import { ArrowRight } from 'lucide-react';

import { Link } from '@/i18n/routing';

import styles from './member-home.module.css';
import rows from './member-rows.module.css';
import type { MemberPortalCopy } from './member-portal-runtime';

type FrameProps = Readonly<{
  actionsRegion: ReactNode;
  caseRegion: ReactNode;
  copy: MemberPortalCopy;
  membershipRegion: ReactNode;
  updatesRegion: ReactNode;
}>;

/**
 * The member home: one task in large type, everything else in quiet rows. The regions keep their
 * reading order; on a wide page the stylesheet puts the task on the left and the rest beside it.
 */
export function MemberPortalFrame({
  actionsRegion,
  caseRegion,
  copy,
  membershipRegion,
  updatesRegion,
}: FrameProps) {
  return (
    <section aria-labelledby="member-portal-title" className={styles.home} data-wp18-theme="member">
      <div className={styles.layout} data-member-home="">
        <h1 id="member-portal-title" className={styles.title}>
          {copy.title}
        </h1>
        <aside data-testid="member-portal-disclaimer" className={styles.disclaimer}>
          {copy.disclaimer}
        </aside>
        <section aria-label={copy.regions.case.label} className={styles.caseRegion}>
          {caseRegion}
        </section>
        <section aria-label={copy.regions.actions.label} className={styles.actions} data-start="">
          {actionsRegion}
        </section>
        <div className={styles.membership}>{membershipRegion}</div>
        <section aria-label={copy.regions.updates.label} className={styles.updates}>
          {updatesRegion}
        </section>
        <div className={`${styles.help} ${rows.linkRow}`}>
          <Link className={rows.rowAction} href="/help-now">
            {copy.navigation.helpNow}
            <ArrowRight aria-hidden="true" />
          </Link>
          <p>{copy.home.help_hint}</p>
        </div>
      </div>
    </section>
  );
}
