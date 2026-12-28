import { OFFICE_FORM } from '@/components/office/office-form';
import { OfficeNextAction } from '@/components/office/office-next-action';
import office from '@/components/ops/office-list.module.css';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { formatNumber } from '@/lib/utils/number';
import { Button, PageHead, Status } from '@interdomestik/ui';
import { ArrowRight, ChevronDown, Clock, CreditCard, Folder, UserRound } from 'lucide-react';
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
  const { branch, health, kpis, oldestLateCase, staffLoad } = data;
  const lateCaseSegment = oldestLateCase ? toLinkPathSegment(oldestLateCase.id) : null;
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

  const priorityCard = () => {
    if (oldestLateCase) {
      return (
        <OfficeNextAction tone="warning" className={styles.hero} testId="branch-home-late">
          <Status tone="turn" className={styles.deadlineStatus}>
            <Clock aria-hidden="true" />
            {t('home.deadline_passed')}
          </Status>
          <div className={styles.heroBody}>
            <h2>{oldestLateCase.title}</h2>
            <DeadlineArt />
          </div>
          {lateCaseSegment !== null && (
            <Button asChild className={styles.heroLink}>
              <Link href={`/admin/claims/${lateCaseSegment}`} prefetch={false}>
                <ArrowRight aria-hidden="true" className="shrink-0" />
                <span>{t('home.view_late_case')}</span>
              </Link>
            </Button>
          )}
        </OfficeNextAction>
      );
    }
    if (kpis.slaBreaches === 0) {
      return (
        <p className={`${office.panel} ${styles.calm}`} data-testid="branch-home-calm">
          <Clock aria-hidden="true" />
          {t('home.no_late_cases')}
        </p>
      );
    }
    return null;
  };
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
          {priorityCard()}

          <section
            className={`${office.panel} ${styles.card}`}
            aria-labelledby="branch-summary-title"
          >
            <h2 id="branch-summary-title">{t('home.summary')}</h2>
            <dl className={styles.rows}>
              {metrics.map(({ id, label, value, Icon }) => (
                <div className={styles.metric} key={id} data-testid={`branch-kpi-${id}`}>
                  <dt>
                    <Icon aria-hidden="true" />
                    {label}
                  </dt>
                  <dd>
                    <span>{formatNumber(value, locale)}</span>
                  </dd>
                </div>
              ))}
            </dl>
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

function TeamLoad({ staff }: Readonly<{ staff: BranchDashboardV2Data['staffLoad'] }>) {
  const t = useTranslations('admin.branches');
  const locale = useLocale();
  const sorted = [...staff].sort((a, b) => b.workload - a.workload);
  const highest = sorted[0]?.workload ?? 0;

  return (
    <section className={`${office.panel} ${styles.card}`} aria-labelledby="branch-team-title">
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
