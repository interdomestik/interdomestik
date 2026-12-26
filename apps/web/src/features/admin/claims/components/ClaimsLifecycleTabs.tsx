'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';

import { ClaimsFilterSelect } from '@/components/admin/claims/claims-filter-select';
import { useRouter } from '@/i18n/routing';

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
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations('admin.claims_page');

  const handleStageChange = (stage: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('page'); // Reset pagination
    params.delete('poolAnchor'); // Reset pool anchor for new filter context

    if (stage === ALL_STAGES) {
      params.delete('lifecycle');
    } else {
      params.set('lifecycle', stage);
    }

    router.push(`?${params.toString()}`);
  };

  const totalCount = Object.values(stats).reduce((sum, count) => sum + count, 0);
  const counted = (name: string, count: number) => `${name} (${count})`;
  const current = LIFECYCLE_STAGES.find(stage => stage === currentStage) ?? ALL_STAGES;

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
        value={current}
        onChange={handleStageChange}
        testId="lifecycle-filter"
      />
    </div>
  );
}
