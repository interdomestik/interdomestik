'use client';

import officeStyles from '@/components/office/claims-filters.module.css';
import { useTranslations } from 'next-intl';

import { ClaimsFilterSelect } from '@/components/admin/claims/claims-filter-select';
import { useClaimsAddressOwner } from '@/components/admin/claims/claims-address';

import { parseCaseStage } from '../lib/case-list-filters';
import type { LifecycleStage, LifecycleStats } from '../types';

interface ClaimsLifecycleTabsProps {
  // Stats use a different tenant scope. Restore counts when the list read uses withTenantAuthority with one set of conditions.
  stats: LifecycleStats;
  /** The page passes it; the address says the same and also knows what is pending. */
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

export function ClaimsLifecycleTabs(_props: Readonly<ClaimsLifecycleTabsProps>) {
  const { choose, shownValue } = useClaimsAddressOwner();
  const t = useTranslations('admin.claims_page');

  // A new filter context starts at the first page and without the pool anchor.
  const handleStageChange = (stage: string) =>
    choose({ lifecycle: stage === ALL_STAGES ? null : stage, poolAnchor: null }, 'push');

  return (
    <div
      className={officeStyles.bar}
      data-office-stage=""
      data-slot="filter-bar"
      data-testid="claims-lifecycle-tabs"
    >
      <ClaimsFilterSelect
        label={t('case_list.columns.stage')}
        options={[
          { value: ALL_STAGES, label: t('case_list.all_stages') },
          ...LIFECYCLE_STAGES.map(stage => ({
            value: stage,
            label: t(`lifecycle_tabs.${stage}`),
          })),
        ]}
        value={parseCaseStage(shownValue('lifecycle')) ?? ALL_STAGES}
        onChange={handleStageChange}
        testId="lifecycle-filter"
      />
    </div>
  );
}
