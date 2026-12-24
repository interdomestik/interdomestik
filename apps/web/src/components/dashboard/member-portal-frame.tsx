import { Row, RowList } from '@interdomestik/ui';
import type { ReactNode } from 'react';

import { Link } from '@/i18n/routing';

import styles from './member-home.module.css';
import type { MemberPortalCopy } from './member-portal-runtime';

type FrameProps = Readonly<{
  actionsRegion: ReactNode;
  caseRegion: ReactNode;
  copy: MemberPortalCopy;
}>;

/**
 * The member home: one task, then card, cases, start and help in the same order for the eye, the
 * keyboard and the screen reader. A wide page puts them in a column beside the task.
 */
export function MemberPortalFrame({ actionsRegion, caseRegion, copy }: FrameProps) {
  return (
    <section
      aria-labelledby="member-portal-title"
      className={styles.home}
      data-frame-page="split"
      data-wp18-theme="member"
    >
      <div className={styles.layout}>
        <h1 id="member-portal-title" className="sr-only">
          {copy.title}
        </h1>
        <aside data-testid="member-portal-disclaimer" className={`type-small ${styles.disclaimer}`}>
          {copy.disclaimer}
        </aside>
        <section aria-label={copy.regions.case.label} className={styles.caseRegion}>
          {caseRegion}
        </section>
        {actionsRegion}
        <div className={styles.help}>
          <h2 className="type-label">{copy.home.help_label}</h2>
          <RowList>
            <Row
              title={copy.navigation.helpNow}
              detail={copy.home.help_hint}
              href="/help-now"
              linkAs={Link}
            />
          </RowList>
        </div>
      </div>
    </section>
  );
}
