'use client';

import { useSiblingNavigationCancel } from '@/hooks/use-sibling-navigation-cancel';
import {
  MEMBER_CASE_FILTERS,
  MEMBER_STATUS_OPTIONS,
  type MemberCaseCounts,
} from '@/lib/api/member-case-filters';
import { formatNumber } from '@/lib/utils/number';
import { cn } from '@/lib/utils';
import { Input } from '@interdomestik/ui';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { useMemberClaimsSearch } from './use-member-claims-search';

// The route mounts one filter and one list as siblings.
const navigationListeners = new Set<() => void>();
let filterNavigationPending = false;

function subscribeToFilterNavigation(listener: () => void) {
  navigationListeners.add(listener);
  return () => {
    navigationListeners.delete(listener);
  };
}

function publishFilterNavigation(pending: boolean) {
  if (filterNavigationPending === pending) return;
  filterNavigationPending = pending;
  for (const listener of navigationListeners) listener();
}

export function useMemberClaimsFilterPending() {
  return useSyncExternalStore(
    subscribeToFilterNavigation,
    () => filterNavigationPending,
    () => false
  );
}

export function ClaimsFilters({
  counts,
  locale,
  showSearch: hasManyCases,
  compact = false,
}: Readonly<{
  counts?: MemberCaseCounts;
  compact?: boolean;
  locale?: string;
  showSearch?: boolean;
}> = {}) {
  const tCommon = useTranslations('common');
  const t = useTranslations('claims');
  const tStatus = useTranslations('claims.status');
  const searchId = useId();
  const filtersId = `${searchId}-status`;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const {
    currentStatus,
    searchValue,
    pendingKind,
    isNavigationPending,
    handleSearch,
    handleStatusChange,
    cancelSearchForNavigation,
  } = useMemberClaimsSearch();

  useSiblingNavigationCancel(cancelSearchForNavigation);
  useEffect(() => {
    publishFilterNavigation(isNavigationPending);
    return () => publishFilterNavigation(false);
  }, [isNavigationPending]);

  const statusOptions = [
    { value: 'all', label: tCommon('all') },
    ...Object.values(MEMBER_STATUS_OPTIONS).map(status => ({
      value: status,
      label: tStatus(status),
    })),
  ];

  const showSearch = !compact || Boolean(searchValue) || hasManyCases;
  const primaryFilters: readonly string[] = MEMBER_CASE_FILTERS;
  const extraStatus = !primaryFilters.includes(currentStatus);
  const showFilter = !compact || extraStatus || hasManyCases;
  const showOptions = showFilter && filtersOpen;
  const labels = {
    all: tCommon('all'),
    'your-turn': t('memberCase.phase.you'),
    office: t('memberCase.phase.office'),
    closed: t('memberList.closedFilter'),
  };
  const activeLabel = statusOptions.find(option => option.value === currentStatus)?.label;

  return (
    <div
      className={cn(
        'grid min-w-0 items-start gap-2 [overflow-wrap:anywhere]',
        !compact && 'min-[900px]:grid-cols-[minmax(0,1fr)_auto]'
      )}
      data-testid="member-claims-filter-region"
      aria-busy={isNavigationPending ? 'true' : 'false'}
    >
      {compact && (
        <fieldset className="grid min-w-0 grid-cols-2 gap-2 min-[720px]:grid-cols-4">
          <legend className="sr-only">{tCommon('filter')}</legend>
          {MEMBER_CASE_FILTERS.map(key => (
            <button
              key={key}
              type="button"
              aria-pressed={currentStatus === key}
              aria-disabled={isNavigationPending || currentStatus === key}
              data-testid={`member-case-filter-${key}`}
              onClick={() => handleStatusChange(key)}
              className="flex min-h-12 min-w-11 flex-wrap items-center justify-between gap-x-2 rounded-[var(--radius)] border border-[hsl(var(--border-strong))] bg-card px-3 py-2 text-start text-[0.9375rem] font-semibold text-primary aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span className="min-w-0">{labels[key]}</span>
              {counts && locale && (
                <strong>
                  {formatNumber(counts[key], locale)}
                  {counts.capped && '+'}
                </strong>
              )}
            </button>
          ))}
        </fieldset>
      )}
      {showSearch && (
        <div className="space-y-2">
          <label htmlFor={searchId} className="block text-sm font-semibold">
            {tCommon('search')}
          </label>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/70"
            />
            <Input
              id={searchId}
              placeholder={t('memberList.searchPlaceholder')}
              className="h-11 min-w-11 border-foreground/60 bg-[hsl(var(--surface))] ps-9 placeholder:text-foreground/70 focus-visible:ring-2 focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
              data-testid="member-claims-search-input"
              readOnly={pendingKind === 'filter'}
              value={searchValue}
              onChange={e => {
                if (pendingKind !== 'filter') handleSearch(e.target.value);
              }}
            />
          </div>
        </div>
      )}

      {showFilter && (
        <button
          type="button"
          aria-expanded={showOptions}
          aria-controls={filtersId}
          onClick={() => setFiltersOpen(open => !open)}
          className="flex min-h-11 min-w-11 w-fit max-w-full items-center gap-2 rounded-[var(--radius)] border border-[hsl(var(--border-strong))] bg-[hsl(var(--surface))] px-3 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring min-[900px]:self-end"
        >
          <span>
            {tCommon('filter')}
            {currentStatus !== 'all' && activeLabel ? ` · ${activeLabel}` : null}
          </span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
        </button>
      )}

      {pendingKind ? (
        <output
          data-testid="member-claims-pending"
          className="type-small block min-[900px]:col-span-2"
        >
          {tCommon('processing')}
        </output>
      ) : null}

      <fieldset
        id={filtersId}
        hidden={!showOptions}
        className={cn('min-w-0 flex-wrap gap-2 min-[900px]:col-span-2', showOptions && 'flex')}
      >
        <legend className="sr-only">{t('table.status')}</legend>
        {statusOptions.map(option => {
          const isActive = currentStatus === option.value;
          const isInert = isNavigationPending || isActive;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={isActive}
              aria-disabled={isInert}
              data-testid={`member-claims-status-filter-${option.value}`}
              className={cn(
                'inline-flex min-h-11 min-w-11 max-w-full items-center justify-center gap-1.5 rounded-[var(--radius)] border px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-disabled:cursor-default forced-colors:border-[CanvasText] forced-colors:focus-visible:outline',
                isActive
                  ? 'border-primary bg-primary-mark font-semibold text-primary forced-colors:border-[Highlight]'
                  : 'border-foreground/60 text-foreground hover:bg-[hsl(var(--surface-strong))]'
              )}
              onClick={() => {
                if (!isInert) handleStatusChange(option.value);
              }}
            >
              {isActive && <Check aria-hidden="true" className="size-4 shrink-0" />}
              {option.label}
            </button>
          );
        })}
      </fieldset>
    </div>
  );
}
