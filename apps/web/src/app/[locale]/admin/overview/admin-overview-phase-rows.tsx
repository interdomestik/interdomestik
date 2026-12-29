import { CasePhase } from '@/components/case-phase/CasePhase';
import {
  CASE_PHASES,
  casePhaseFromStatus,
  type CasePhaseName,
} from '@/components/case-phase/case-phase';
import {
  LIFECYCLE_STAGE_STATUSES,
  STATUS_TO_LIFECYCLE,
  type LifecycleStage,
} from '@/features/admin/claims/types';
import type { AdminOverviewReadModel } from '@/features/admin/overview/server/get-admin-overview-data';
import { Link } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';
import { CircleHelp, Clock } from 'lucide-react';
import { AdminHomePanel } from './admin-home-parts';
import { AdminOverviewPhaseSort } from './admin-overview-phase-sort';
import styles from './admin-home.module.css';

const PHASE_ORDER = Object.keys(CASE_PHASES);

/** A phase links only when a lifecycle filter covers that phase's complete set of statuses. */
function exactLifecycleQueueStage(phase: CasePhaseName): LifecycleStage | undefined {
  const phaseStatuses = Object.keys(STATUS_TO_LIFECYCLE).filter(
    status => casePhaseFromStatus(status) === phase
  );
  return (Object.keys(LIFECYCLE_STAGE_STATUSES) as LifecycleStage[]).find(stage => {
    const statuses = LIFECYCLE_STAGE_STATUSES[stage];
    return (
      statuses.length === phaseStatuses.length &&
      statuses.every(status => phaseStatuses.includes(status))
    );
  });
}

function groupPhaseRows(rows: AdminOverviewReadModel['claimsByStage']) {
  const grouped = new Map<
    string,
    { key: string; stage: string; phase: CasePhaseName | null; count: number }
  >();

  for (const { stage, count } of rows) {
    const phase = casePhaseFromStatus(stage);
    const key = phase ? `phase:${phase}` : `status:${stage}`;
    const existing = grouped.get(key);
    if (existing) existing.count += count;
    else grouped.set(key, { key, stage, phase, count });
  }

  return [...grouped.values()].sort(
    (a, b) =>
      (a.phase ? PHASE_ORDER.indexOf(a.phase) : PHASE_ORDER.length) -
      (b.phase ? PHASE_ORDER.indexOf(b.phase) : PHASE_ORDER.length)
  );
}

export function AdminOverviewPhaseRows({
  rows,
  title,
  emptyLabel,
  unknownLabel,
  locale,
}: Readonly<{
  rows: AdminOverviewReadModel['claimsByStage'];
  title: string;
  emptyLabel: string;
  unknownLabel: string;
  locale: string;
}>) {
  const phases = groupPhaseRows(rows);
  const total = phases.reduce((sum, { count }) => sum + count, 0);
  const largest = phases.reduce((max, { count }) => Math.max(max, count), 1);

  return (
    <AdminHomePanel
      icon={Clock}
      title={title}
      count={formatNumber(total, locale)}
      testId="admin-overview-by-stage"
    >
      {phases.length > 0 ? (
        <AdminOverviewPhaseSort
          rows={phases.map(({ key, stage, phase, count }) => ({
            key,
            count,
            content: (
              <PhaseRow
                phase={phase}
                stage={stage}
                count={count}
                largest={largest}
                locale={locale}
                unknownLabel={unknownLabel}
              />
            ),
          }))}
        />
      ) : (
        <p data-testid="admin-overview-stage-empty">{emptyLabel}</p>
      )}
    </AdminHomePanel>
  );
}

function PhaseRow({
  phase,
  stage,
  count,
  largest,
  locale,
  unknownLabel,
}: Readonly<{
  phase: CasePhaseName | null;
  stage: string;
  count: number;
  largest: number;
  locale: string;
  unknownLabel: string;
}>) {
  const queueStage = phase && exactLifecycleQueueStage(phase);
  const label = phase ? (
    <CasePhase phase={phase} turn={null} size="label" />
  ) : (
    <span className={styles.unknown}>
      <CircleHelp aria-hidden="true" />
      <span>{stage === 'unknown' ? unknownLabel : `${unknownLabel} (${stage})`}</span>
    </span>
  );
  return (
    <>
      {queueStage ? (
        <Link
          href={`/admin/claims?lifecycle=${queueStage}`}
          className={`${styles.target} ${styles.stageLink}`}
          data-testid="admin-overview-stage-link"
          prefetch={false}
        >
          {label}
        </Link>
      ) : (
        label
      )}
      <meter aria-hidden="true" className={styles.bar} value={count} max={largest} />
      <span className={styles.phaseCount}>{formatNumber(count, locale)}</span>
    </>
  );
}
