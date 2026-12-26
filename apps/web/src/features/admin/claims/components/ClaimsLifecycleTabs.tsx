'use client';

import { useTranslations } from 'next-intl';

import { ClaimsFilterSelect } from '@/components/admin/claims/claims-filter-select';
import { useOfficeFilterOwner } from '@/components/admin/office-filter-navigation';

import type { LifecycleStage, LifecycleStats } from '../types';

interface ClaimsLifecycleTabsProps {
  stats: LifecycleStats;
  currentStage?: LifecycleStage;
}

const ALL_STAGES = 'all';
const LIFECYCLE_STAGES: LifecycleStage[] = [
  'intake',
  'verification',
  'processing',
  'negotiation',
  'legal',
  'completed',
];

/** The stage filter: one list whose entries say how many cases stand in each stage. */
export function ClaimsLifecycleTabs({ stats, currentStage }: Readonly<ClaimsLifecycleTabsProps>) {
  const owner = useOfficeFilterOwner();
  const t = useTranslations('admin.claims_page');
  const current = LIFECYCLE_STAGES.find(stage => stage === currentStage) ?? ALL_STAGES;
  const onItsWay = owner?.onItsWay?.lifecycle;
  const shown = onItsWay === undefined ? current : (onItsWay ?? ALL_STAGES);

  const handleStageChange = (stage: string) => {
    const lifecycle = stage === ALL_STAGES ? null : stage;
    // A new filter context starts at the first page and without the pool anchor.
    owner?.request.current?.({ lifecycle, poolAnchor: null });
  };

  const totalCount = Object.values(stats).reduce((sum, count) => sum + count, 0);
  const counted = (name: string, count: number) => `${name} (${count})`;

  return (
    <div data-office-stage="" data-slot="filter-bar" data-testid="claims-lifecycle-tabs">
      <ClaimsFilterSelect
        label={t('case_list.columns.stage')}
        options={[
          { value: ALL_STAGES, label: counted(t('case_list.all_stages'), totalCount) },
          ...LIFECYCLE_STAGES.map(stage => ({
            value: stage,
            label: counted(t(`lifecycle_tabs.${stage}`), stats[stage]),
          })),
        ]}
        value={shown}
        onChange={handleStageChange}
        testId="lifecycle-filter"
      />
    </div>
  );
}
