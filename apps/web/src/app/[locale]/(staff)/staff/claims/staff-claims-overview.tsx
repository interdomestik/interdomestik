import { Button } from '@interdomestik/ui';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { formatPilotDate } from '@/lib/utils/date';
import { formatNumber } from '@/lib/utils/number';
import type {
  StaffQueueDeadline,
  StaffQueuePage,
  StaffQueueView,
} from '@interdomestik/domain-claims';
import { staffQueueFacets } from './staff-claims-page-filters';
import { staffDeadlineSection } from './staff-case-next-step';
import { buildStaffClaimsHref } from './_claims-href';
import styles from './staff-queue-workspace.module.css';

type Translate = (key: string, values?: Record<string, string | number>) => string;

export function StaffClaimsOverview({
  view,
  filters,
  locale,
  tClaims,
  queue,
}: Readonly<{
  view: StaffQueueView;
  queue: StaffQueuePage;
  filters: Parameters<typeof buildStaffClaimsHref>[0];
  locale: string;
  tClaims: Translate;
}>) {
  return (
    <>
      {queue.assignedCap ? (
        <section
          className={styles.late}
          aria-labelledby="staff-late-title"
          data-testid="staff-claims-late-case"
        >
          <div className={styles.lateCopy}>
            <h2 id="staff-late-title">{tClaims('staff_queue.picture.late_incomplete')}</h2>
          </div>
        </section>
      ) : (
        queue.oldestLate && <LateCase claim={queue.oldestLate} locale={locale} tClaims={tClaims} />
      )}
      <nav
        className={styles.facets}
        aria-label={tClaims('staff_queue.filters_label')}
        data-testid="staff-claims-page-filters"
      >
        {staffQueueFacets(queue.counts, view).map(({ value, count }) => (
          <Link
            key={value}
            href={buildStaffClaimsHref({ ...filters, view: value })}
            prefetch={false}
            aria-current={view === value ? 'true' : undefined}
            aria-describedby={
              value === 'late' && queue.assignedCap ? 'staff-late-title' : undefined
            }
            data-testid={`staff-claims-page-filter-${value}`}
          >
            <span>{tClaims(`staff_queue.picture.filter.${value}`)}</span>
            <b>
              {formatNumber(value === 'late' ? (queue.assignedCap ?? count) : count, locale)}
              {(value === 'late' ? queue.assignedCap !== null : queue.capped) && '+'}
            </b>
          </Link>
        ))}
      </nav>
    </>
  );
}

function LateCase({
  claim,
  locale,
  tClaims,
}: Readonly<{
  claim: StaffQueueDeadline;
  locale: string;
  tClaims: Translate;
}>) {
  const { dueAt, source } = claim;
  const member = source === 'member_request';
  const title = claim.title || claim.claimNumber || claim.id;
  const reference = claim.claimNumber?.replace(/^CLM-[A-Z0-9]{2,10}-\d{4}-0*(\d{2,6})$/i, '$1');
  const caseSegment = toLinkPathSegment(claim.id);
  return (
    <section
      className={styles.late}
      aria-labelledby="staff-late-title"
      data-testid="staff-claims-late-case"
    >
      <div className={styles.lateCopy}>
        <span className={styles.lateFlag}>{tClaims('staff_queue.picture.late')}</span>
        <h2 id="staff-late-title">
          {title}
          {reference && reference !== title && <> · {reference}</>}
        </h2>
        <p data-testid="staff-claims-late-task">
          {tClaims(
            member ? 'staff_queue.picture.contact_member' : 'staff_queue.picture.register_task'
          )}
        </p>
        <p data-testid="staff-claims-late-deadline">
          {tClaims(
            member ? 'staff_queue.picture.member_deadline' : 'staff_queue.picture.office_deadline'
          )}{' '}
          <time dateTime={dueAt}>{formatPilotDate(dueAt, locale, '')}</time>
        </p>
      </div>
      <svg className={styles.clock} viewBox="0 0 104 76" fill="none" aria-hidden="true">
        <ellipse cx="52" cy="62" rx="46" ry="8" fill="hsl(var(--primary-soft))" />
        <circle cx="76" cy="24" r="20" fill="hsl(var(--warning-soft))" />
        <g stroke="hsl(var(--primary-hover))" strokeWidth="2" strokeLinecap="round">
          <rect x="13" y="18" width="60" height="47" rx="6" fill="hsl(var(--surface))" />
          <path d="M13 34h60V24a6 6 0 0 0-6-6H19a6 6 0 0 0-6 6z" fill="hsl(var(--primary-mark))" />
          <path d="M25 12v12m35-12v12M24 44h6m8 0h6m-20 9h6m8 0h6" />
          <circle cx="75" cy="50" r="20" fill="hsl(var(--surface))" />
          <circle cx="75" cy="50" r="16" />
          <path d="M75 40v10l8 5" />
        </g>
      </svg>
      {caseSegment !== null && (
        <Button asChild className={styles.lateAction}>
          <Link
            href={`/staff/claims/${caseSegment}#${staffDeadlineSection(source)}`}
            prefetch={false}
          >
            {tClaims('staff_queue.picture.open_follow_up')}
          </Link>
        </Button>
      )}
    </section>
  );
}
