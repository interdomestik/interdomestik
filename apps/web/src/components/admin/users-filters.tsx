'use client';

import { CaseFilterLabel, CaseFilterSearch } from '@/components/office/case-filter-controls';
import officeStyles from '@/components/office/claims-filters.module.css';
import { usePathname } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { Input } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import { useAdminUsersSearch } from './admin-users-search-provider';

type FilterOption = {
  label: string;
  value: string;
};

function buildAdminUsersUrl(
  currentParams: URLSearchParams,
  updates: Record<string, string | null>
): string {
  const params = new URLSearchParams(currentParams.toString());
  params.delete('page');

  Object.entries(updates).forEach(([key, value]) => {
    const isAllFilterSentinel = (key === 'role' || key === 'assignment') && value === 'all';
    const shouldDelete = value === null || value === '' || isAllFilterSentinel;

    if (shouldDelete) {
      params.delete(key);
      return;
    }

    params.set(key, value);
  });

  const query = params.toString();
  return query ? `?${query}` : '';
}

function FilterButtonGroup({
  activeValue,
  canReselectActive,
  isNavigationPending,
  label,
  onSelect,
  options,
  testIdPrefix,
}: {
  activeValue: string;
  canReselectActive: boolean;
  isNavigationPending: boolean;
  label: string;
  onSelect: (value: string) => void;
  options: FilterOption[];
  testIdPrefix: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="type-label">{label}</span>
      {options.map(option => {
        const isActive = activeValue === option.value;
        const isInert = isNavigationPending || (isActive && !canReselectActive);

        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={isActive}
            aria-disabled={isInert}
            disabled={isInert}
            data-testid={`${testIdPrefix}-${option.value}`}
            className={cn(
              'min-h-11 max-w-full border border-input bg-card px-3 py-1 text-sm text-foreground disabled:opacity-70',
              isActive && 'border-primary bg-[hsl(var(--primary-soft))] text-primary'
            )}
            onClick={() => onSelect(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function UsersFilters({
  hideRole = false,
  hideAssignment = false,
}: {
  hideRole?: boolean;
  hideAssignment?: boolean;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const t = useTranslations('admin.users_filters');
  const tCommon = useTranslations('common');

  const tClaims = useTranslations('admin.claims_page');
  const groupId = useId();
  const [isOpen, setIsOpen] = useState(false);

  const currentRole = searchParams.get('role') || 'all';
  const currentAssignment = searchParams.get('assignment') || 'all';

  const search = useAdminUsersSearch();
  if (!search) throw new Error('UsersFilters requires AdminUsersSearchProvider');
  const {
    searchValue,
    setSearchValue,
    submitSearch,
    pendingKind,
    isNavigationPending,
    hasRetainedFilterTarget,
    navigate,
    withDraftSearch,
  } = search;

  const roleOptions = [
    { value: 'all', label: t('roles.all') },
    { value: 'user', label: t('roles.user') },
    { value: 'agent', label: t('roles.agent') },
    { value: 'staff', label: t('roles.staff') },
    { value: 'admin', label: t('roles.admin') },
  ];

  const assignmentOptions = [
    { value: 'all', label: t('assignments.all') },
    { value: 'assigned', label: t('assignments.assigned') },
    { value: 'unassigned', label: t('assignments.unassigned') },
  ];

  const updateParams = (key: 'role' | 'assignment', value: string) => {
    if (
      isNavigationPending ||
      ((key === 'role' ? currentRole : currentAssignment) === value &&
        !hasRetainedFilterTarget(key))
    )
      return;
    navigate(
      withDraftSearch(`${pathname}${buildAdminUsersUrl(searchParams, { [key]: value })}`, key),
      key
    );
  };

  const hasFilters = !hideRole || !hideAssignment;
  const active = [
    !hideRole &&
      currentRole !== 'all' &&
      roleOptions.find(option => option.value === currentRole)?.label,
    !hideAssignment &&
      currentAssignment !== 'all' &&
      assignmentOptions.find(option => option.value === currentAssignment)?.label,
  ].filter((label): label is string => typeof label === 'string');

  return (
    <div
      data-slot="filter-bar"
      className={officeStyles.bar}
      data-testid="admin-users-filter-region"
      aria-busy={isNavigationPending ? 'true' : 'false'}
    >
      <CaseFilterSearch>
        <Input
          placeholder={t('search_placeholder') || `${tCommon('search')}...`}
          type="search"
          className="min-h-11"
          data-testid="admin-users-search-input"
          value={searchValue}
          onChange={e => setSearchValue(e.target.value)}
          onKeyDown={e => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            submitSearch();
          }}
        />
      </CaseFilterSearch>
      {pendingKind ? (
        <div
          data-testid="admin-users-filters-pending"
          role="status"
          aria-live="polite"
          className="order-last col-span-full text-xs font-medium text-muted-foreground"
        >
          {tCommon('processing')}
        </div>
      ) : null}
      {hasFilters && (
        <button
          type="button"
          data-slot="filter-toggle"
          data-active={active.length ? '' : undefined}
          aria-expanded={isOpen}
          aria-controls={groupId}
          onClick={() => setIsOpen(current => !current)}
        >
          <CaseFilterLabel label={tClaims('case_list.filters')} active={active} />
        </button>
      )}
      <div
        id={groupId}
        data-slot={hasFilters ? 'filter-group' : undefined}
        data-open={isOpen ? '' : undefined}
        hidden={!hasFilters}
      >
        {!hideRole && (
          <FilterButtonGroup
            activeValue={currentRole}
            canReselectActive={hasRetainedFilterTarget('role')}
            isNavigationPending={isNavigationPending}
            label={t('labels.role')}
            onSelect={value => updateParams('role', value)}
            options={roleOptions}
            testIdPrefix="admin-users-role-filter"
          />
        )}

        {!hideAssignment && (
          <FilterButtonGroup
            activeValue={currentAssignment}
            canReselectActive={hasRetainedFilterTarget('assignment')}
            isNavigationPending={isNavigationPending}
            label={t('labels.assignment')}
            onSelect={value => updateParams('assignment', value)}
            options={assignmentOptions}
            testIdPrefix="admin-users-assignment-filter"
          />
        )}
      </div>
    </div>
  );
}
