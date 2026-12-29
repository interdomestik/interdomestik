import { fromBranchHome } from '@/components/admin/branch-home-links';
import { OFFICE_FORM } from '@/components/office/office-form';
import { OfficeNextAction } from '@/components/office/office-next-action';
import office from '@/components/ops/office-list.module.css';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { formatNumber } from '@/lib/utils/number';
import { Button, PageHead, Status } from '@interdomestik/ui';
import {
  ArrowDown,
  ArrowRight,
  ChevronDown,
  Clock,
  CreditCard,
  Folder,
  UserRound,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { BranchDashboardV2Data } from '../server/branch-dashboard-v2-types';
import { AgentHealthPanel } from './AgentHealthPanel';
import { BranchDashboardHeader } from './BranchDashboardHeader';
import { BranchKpiRow } from './BranchKpiRow';
import { ClaimsPipelinePanel } from './ClaimsPipelinePanel';
import { OperationalAlertsPanel } from './OperationalAlertsPanel';
import styles from './branch-home.module.css';

export function BranchHome({
  data,
  back,
}: Readonly<{ data: BranchDashboardV2Data; back: ReactNode }>) {
  const t = useTranslations('admin.branches');
  const locale = useLocale();
  const { branch, health, kpis, staffLoad } = data;
  const metrics = [
    { id: 'open-claims', label: t('home.open_cases'), value: kpis.openClaims, Icon: Folder },
    {
      id: 'cash-pending',
      label: t('home.cash_waiting'),
      value: kpis.cashPending,
      Icon: CreditCard,
    },
    { id: 'sla-breaches', label: t('home.late_cases'), value: kpis.slaBreaches, Icon: Clock },
  ];

  return (
    <div
      {...OFFICE_FORM}
      className={`${office.targets} ${styles.home}`}
      data-testid="branch-home-ready"
    >
      <PageHead
        title={<span data-testid="branch-dashboard-title">{branch.name}</span>}
        className={styles.heading}
      />

      <div className={styles.columns}>
        <div className={styles.stack}>
          <LateCases count={kpis.slaBreaches} oldest={data.oldestLateCase} />

          <section
            className={`${office.panel} ${styles.card}`}
            aria-labelledby="branch-summary-title"
          >
            <h2 id="branch-summary-title">{t('home.summary')}</h2>
            <dl className={styles.rows}>
              {metrics.map(({ id, label, value, Icon }) => (
                <div className={styles.metric} key={id} data-testid={`branch-kpi-${id}`}>
                  <dt>
                    {id === 'sla-breaches' ? (
                      <a
                        href="#branch-late-cases"
                        className={`${styles.sectionLink} ${styles.metricLink}`}
                        aria-describedby="branch-late-count"
                      >
                        <Icon aria-hidden="true" />
                        {label}
                      </a>
                    ) : (
                      <>
                        <Icon aria-hidden="true" />
                        {label}
                      </>
                    )}
                  </dt>
                  <dd id={id === 'sla-breaches' ? 'branch-late-count' : undefined}>
                    <span>{formatNumber(value, locale)}</span>
                  </dd>
                </div>
              ))}
            </dl>
            <a href="#branch-team-load" className={styles.sectionLink}>
              <ArrowDown aria-hidden="true" />
              {t('home.team_load')}
            </a>
          </section>
        </div>

        <TeamLoad staff={staffLoad} />
      </div>

      <div className={styles.stack}>
        <BranchDisclosure id="branch-home-agent-health" label={t('agent_health.title')}>
          <AgentHealthPanel agents={data.agentHealth} />
        </BranchDisclosure>
        <BranchDisclosure id="branch-home-pipeline" label={t('pipeline.title')}>
          <ClaimsPipelinePanel pipeline={data.pipeline} />
        </BranchDisclosure>
        <BranchDisclosure id="branch-home-alerts" label={t('alerts.title')}>
          <OperationalAlertsPanel alerts={kpis} />
        </BranchDisclosure>
        <BranchDisclosure id="branch-home-operational" label={t('view_dashboard_subtitle')}>
          <BranchDashboardHeader branch={branch} health={health} showTitle={false} />
          <BranchKpiRow kpis={kpis} totalsOnly />
          {back}
        </BranchDisclosure>
      </div>
    </div>
  );
}

function LateCases({
  count,
  oldest,
}: Readonly<{ count: number; oldest: BranchDashboardV2Data['oldestLateCase'] }>) {
  const t = useTranslations('admin.branches');
  const tClaim = useTranslations('admin.claims_page');
  const locale = useLocale();
  const segment = oldest ? toLinkPathSegment(oldest.id) : null;
  // The current branch KPI filters submitted cases by createdAt (kpi-definitions.ts).
  const threshold = formatNumber(30, locale);
  const age = `${t('pipeline.statuses.submitted')} · ${tClaim('source.created')} > ${threshold} ${tClaim('next_actions.days')}`;

  return (
    <section
      id="branch-late-cases"
      tabIndex={-1}
      aria-labelledby="branch-late-title"
      className={styles.sectionTarget}
    >
      <h2 id="branch-late-title" className="sr-only">
        {t('home.late_cases')}
      </h2>
      {oldest ? (
        <OfficeNextAction tone="warning" className={styles.hero} testId="branch-home-late">
          <Status tone="turn" className={styles.deadlineStatus}>
            <Clock aria-hidden="true" />
            {age}
          </Status>
          <div className={styles.heroBody}>
            <h3>{oldest.title}</h3>
            <DeadlineArt />
          </div>
          {segment !== null && (
            <Button asChild className={styles.heroLink}>
              <Link href={fromBranchHome(`/admin/claims/${segment}`)} prefetch={false}>
                <ArrowRight aria-hidden="true" className="shrink-0" />
                <span>{t('home.view_late_case')}</span>
              </Link>
            </Button>
          )}
        </OfficeNextAction>
      ) : (
        <div className={`${office.panel} ${styles.calm}`}>
          <Clock aria-hidden="true" />
          <div>
            {count === 0 && <p data-testid="branch-home-calm">{t('home.no_late_cases')}</p>}
            <p>{age}</p>
          </div>
        </div>
      )}
    </section>
  );
}

function TeamLoad({ staff }: Readonly<{ staff: BranchDashboardV2Data['staffLoad'] }>) {
  const t = useTranslations('admin.branches');
  const locale = useLocale();
  const sorted = [...staff].sort((a, b) => b.workload - a.workload);
  const highest = sorted[0]?.workload ?? 0;

  return (
    <section
      id="branch-team-load"
      tabIndex={-1}
      className={`${office.panel} ${styles.card} ${styles.sectionTarget}`}
      aria-labelledby="branch-team-title"
    >
      <h2 id="branch-team-title">{t('home.team_load')}</h2>
      {staff.length === 0 ? (
        <p className={styles.caption}>{t('staff_load.no_staff')}</p>
      ) : (
        <>
          {highest === 0 && <p className={styles.caption}>{t('home.no_load')}</p>}
          <ul className={styles.rows} aria-labelledby="branch-team-title">
            {sorted.map(person => (
              <li className={styles.person} key={person.id} data-testid="branch-home-person">
                <div className={styles.personLabel}>
                  <UserRound aria-hidden="true" />
                  {person.name}
                </div>
                <span data-testid="branch-home-person-load">
                  {formatNumber(person.workload, locale)}
                </span>
                <div className={styles.track} aria-hidden="true">
                  <div
                    className={styles.fill}
                    data-testid="branch-home-load-fill"
                    style={{ width: `${highest > 0 ? (person.workload / highest) * 100 : 0}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function BranchDisclosure({
  id,
  label,
  children,
}: Readonly<{ id: string; label: string; children: ReactNode }>) {
  return (
    <details className={`${office.panel} ${styles.disclosure}`} data-testid={id}>
      <summary>
        {label}
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className={styles.stack}>{children}</div>
    </details>
  );
}

function DeadlineArt() {
  return (
    <svg className={styles.art} viewBox="0 0 136 98" aria-hidden="true" focusable="false">
      <ellipse cx="68" cy="55" rx="64" ry="39" fill="hsl(var(--primary-mark))" />
      <circle cx="95" cy="30" r="25" fill="hsl(var(--warning-soft))" />
      <path d="M8 76Q32 55 69 74T130 68Q121 94 64 94T8 76" fill="hsl(var(--brand-mint))" />
      <g
        stroke="hsl(var(--brand-deep))"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="18" y="24" width="80" height="60" rx="7" fill="hsl(var(--surface))" />
        <path d="M18 42V31a7 7 0 0 1 7-7h66a7 7 0 0 1 7 7v11Z" fill="var(--branch-art-blue)" />
        <path d="M34 17v14m42-14v14M31 53h7m11 0h7M31 66h7m11 0h7" fill="none" />
        <circle cx="96" cy="63" r="25" fill="hsl(var(--primary-mark))" />
        <circle cx="96" cy="63" r="20" fill="hsl(var(--surface))" />
        <path d="M96 50v13l10 6" fill="none" />
      </g>
    </svg>
  );
}
