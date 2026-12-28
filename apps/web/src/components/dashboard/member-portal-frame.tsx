import { Row, RowList } from '@interdomestik/ui';
import { ChevronRight, Folder, Shield, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

import { Link } from '@/i18n/routing';

import { headlineClass } from './member-headline';
import styles from './member-home.module.css';
import type { MemberPortalCopy } from './member-portal-runtime';

type FrameProps = Readonly<{
  actionsRegion: ReactNode;
  caseRegion: ReactNode;
  copy: MemberPortalCopy;
}>;

export function MemberPortalFrame({ actionsRegion, caseRegion, copy }: FrameProps) {
  return (
    <section
      aria-labelledby="member-portal-title"
      className={styles.home}
      data-testid="member-home-view"
      data-wp18-theme="member"
    >
      <div className={styles.layout}>
        <h1
          id="member-portal-title"
          className={`${headlineClass(copy.home.greeting)} ${styles.greeting}`}
        >
          {copy.home.greeting}
        </h1>
        <section aria-label={copy.regions.case.label} className={styles.caseRegion}>
          {caseRegion}
        </section>
        <QuickEntries copy={copy} />
        <details className={styles.more} data-testid="member-home-more">
          <summary
            className={`${styles.panel} ${styles.quickLink} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
          >
            <span>{copy.home.more}</span>
            <ChevronRight aria-hidden="true" />
          </summary>
          <aside data-testid="member-portal-disclaimer" className="type-small">
            {copy.disclaimer}
          </aside>
          {actionsRegion}
          <div>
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
        </details>
      </div>
    </section>
  );
}

function QuickEntries({ copy }: Readonly<{ copy: MemberPortalCopy }>) {
  const links = [
    { href: '/member/claim-report', label: copy.home.report_accident, Icon: TriangleAlert },
    { href: '/member/claims', label: copy.home.my_cases, Icon: Folder },
    { href: '/member/membership', label: copy.navigation.membership, Icon: Shield },
  ] as const;
  return (
    <div className={styles.quick}>
      <h2>{copy.home.quick_access}</h2>
      <ul aria-label={copy.home.quick_access} className={styles.panel}>
        {links.map(({ href, label, Icon }, index) => (
          <li key={href}>
            <Link
              href={href}
              className={`${styles.quickLink} ${index === 0 ? styles.accident : ''}`}
            >
              <Icon aria-hidden="true" />
              <span>{label}</span>
              <ChevronRight aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
