import { ACTIONABLE_CLAIM_STATUSES } from '@interdomestik/domain-claims';

import { buildStaffClaimsHref } from './_claims-href';

type QueueFilters = Parameters<typeof buildStaffClaimsHref>[0];
type Translator = (key: string, values?: Record<string, string | number>) => string;

export function buildStaffClaimsFilterOptions({
  currentAssignment,
  currentDiasporaOrigin,
  currentSearch,
  currentStatus,
  view,
  role,
  tClaims,
  tStatus,
}: {
  currentAssignment: QueueFilters['assigned'];
  currentDiasporaOrigin: QueueFilters['diasporaOrigin'];
  currentSearch?: string;
  currentStatus: QueueFilters['status'];
  view?: NonNullable<QueueFilters['view']>;
  role: string | null | undefined;
  tClaims: Translator;
  tStatus: (key: string) => string;
}) {
  const assignmentOptions =
    role === 'staff'
      ? [
          { value: 'all' as const, label: tClaims('staff_queue.assignment_filter.all_staff') },
          { value: 'mine' as const, label: tClaims('staff_queue.assignment_filter.mine') },
          {
            value: 'unassigned' as const,
            label: tClaims('staff_queue.assignment_state.unassigned'),
          },
        ]
      : [
          { value: 'all' as const, label: tClaims('staff_queue.assignment_filter.all_branch') },
          {
            value: 'unassigned' as const,
            label: tClaims('staff_queue.assignment_state.unassigned'),
          },
        ];
  const assignmentFilterOptions = assignmentOptions.map(option => ({
    ...option,
    href: buildStaffClaimsHref({
      assigned: option.value,
      diasporaOrigin: currentDiasporaOrigin,
      search: currentSearch,
      view,
      status: currentStatus,
    }),
    isActive: currentAssignment === option.value,
    testId: `staff-claims-assigned-filter-${option.value}`,
  }));
  const statusFilterOptions = [
    {
      href: buildStaffClaimsHref({
        assigned: currentAssignment,
        diasporaOrigin: currentDiasporaOrigin,
        search: currentSearch,
        view,
      }),
      isActive: !currentStatus,
      label: tClaims('staff_queue.all_actionable'),
      testId: 'staff-claims-status-filter-all',
      value: 'all',
    },
    ...ACTIONABLE_CLAIM_STATUSES.map(status => ({
      href: buildStaffClaimsHref({
        assigned: currentAssignment,
        diasporaOrigin: currentDiasporaOrigin,
        search: currentSearch,
        view,
        status,
      }),
      isActive: currentStatus === status,
      label: tStatus(status),
      testId: `staff-claims-status-filter-${status}`,
      value: status,
    })),
  ];
  const diasporaFilterOptions = [
    {
      href: buildStaffClaimsHref({
        assigned: currentAssignment,
        diasporaOrigin: 'all',
        search: currentSearch,
        view,
        status: currentStatus,
      }),
      isActive: currentDiasporaOrigin === 'all',
      label: tClaims('staff_queue.diaspora_filter.all'),
      testId: 'staff-claims-diaspora-filter-all',
      value: 'all',
    },
    {
      href: buildStaffClaimsHref({
        assigned: currentAssignment,
        diasporaOrigin: 'diaspora',
        search: currentSearch,
        view,
        status: currentStatus,
      }),
      isActive: currentDiasporaOrigin === 'diaspora',
      label: tClaims('staff_queue.diaspora_filter.diaspora'),
      testId: 'staff-claims-diaspora-filter-diaspora',
      value: 'diaspora',
    },
  ];

  return { assignmentFilterOptions, statusFilterOptions, diasporaFilterOptions };
}
