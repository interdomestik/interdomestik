'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';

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
  // The choice that is on its way; it ends with the next address, whichever that is.
  const address = useSearchParams().toString();
  const [chosen, setChosen] = useState<{ stage: string; from: string } | null>(null);
  if (chosen && chosen.from !== address) setChosen(null);

  const handleStageChange = (stage: string) => {
    const lifecycle = stage === ALL_STAGES ? null : stage;
    // A new filter context starts at the first page and without the pool anchor.
    if (owner?.current?.({ lifecycle, poolAnchor: null })) setChosen({ stage, from: address });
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
        value={chosen?.stage ?? current}
        onChange={handleStageChange}
        testId="lifecycle-filter"
      />
    </div>
  );
}
