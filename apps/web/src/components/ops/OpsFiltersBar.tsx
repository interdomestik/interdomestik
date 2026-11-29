'use client';

import { Button, Input } from '@interdomestik/ui';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useId, type MouseEvent, type ReactNode } from 'react';
import { OPS_TEST_IDS } from './testids';

export type OpsFilterTab = {
  id: string;
  label: string;
  icon?: ReactNode;
  testId?: string;
  href?: string;
};

interface OpsFiltersBarProps {
  tabs: OpsFilterTab[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  searchPlaceholder: string;
  /** Optional persistent visible label; when absent the placeholder names the field (today's behaviour). */
  searchLabel?: string;
  /**
   * Optional appearance for the non-link tabs (concept A screens). When set, tabs use the ghost
   * variant with these classes, the active tab adds `activeTabClassName` and exposes its state with
   * `aria-pressed`. Absent: today's default/outline buttons, unchanged.
   */
  tabClassName?: string;
  /** `bare` renders an unboxed toolbar. */
  appearance?: 'card' | 'bare';
  activeTabClassName?: string;
  searchInputTestId?: string;
  rightActions?: ReactNode;
  className?: string;
  isPending?: boolean;
  searchDisabled?: boolean;
}

function isPrimaryNavigationClick(event: MouseEvent<HTMLElement>) {
  return event.button === 0 && !event.metaKey && !event.altKey && !event.ctrlKey && !event.shiftKey;
}

export function OpsFiltersBar({
  tabs,
  activeTab,
  onTabChange,
  searchQuery,
  onSearchChange,
  searchPlaceholder,
  searchLabel,
  tabClassName,
  activeTabClassName,
  appearance = 'card',
  searchInputTestId,
  rightActions,
  className,
  isPending = false,
  searchDisabled = false,
}: Readonly<OpsFiltersBarProps>) {
  const searchInputId = useId();
  const containerClasses = [
    appearance === 'bare'
      ? 'flex min-w-0 flex-col sm:flex-row sm:flex-wrap items-start sm:items-end justify-between gap-4'
      : 'flex min-w-0 flex-col sm:flex-row sm:flex-wrap items-start sm:items-center justify-between gap-4 p-4 rounded-lg border border-white/5 bg-card/30 backdrop-blur-sm',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={containerClasses} data-testid={OPS_TEST_IDS.FILTERS.BAR}>
      <div
        className="flex w-full flex-wrap gap-2 sm:w-auto"
        data-testid={OPS_TEST_IDS.FILTERS.TABS}
      >
        {tabs.map(tab => {
          const isActive = tab.id === activeTab;

          return tab.href ? (
            <Button
              key={tab.id}
              asChild
              variant={isActive ? 'default' : 'outline'}
              size="sm"
              className="gap-2"
            >
              <Link
                href={tab.href}
                scroll={false}
                prefetch={false}
                data-testid={tab.testId ?? OPS_TEST_IDS.FILTERS.TAB(tab.id)}
                aria-disabled={isPending || isActive || undefined}
                tabIndex={isPending || isActive ? -1 : undefined}
                onClick={event => {
                  if (!isPrimaryNavigationClick(event)) {
                    return;
                  }

                  event.preventDefault();

                  if (isPending || isActive) {
                    return;
                  }

                  onTabChange(tab.id);
                }}
              >
                {tab.icon}
                {tab.label}
              </Link>
            </Button>
          ) : (
            <Button
              key={tab.id}
              variant={tabClassName ? 'ghost' : isActive ? 'default' : 'outline'}
              size="sm"
              type="button"
              disabled={isPending || isActive}
              aria-pressed={tabClassName ? isActive : undefined}
              onClick={event => {
                event.preventDefault();

                if (isPending || isActive) {
                  return;
                }

                onTabChange(tab.id);
              }}
              className={
                tabClassName
                  ? ['gap-2', tabClassName, isActive ? activeTabClassName : undefined]
                      .filter(Boolean)
                      .join(' ')
                  : 'gap-2'
              }
              data-testid={tab.testId ?? OPS_TEST_IDS.FILTERS.TAB(tab.id)}
            >
              {tab.icon}
              {tab.label}
            </Button>
          );
        })}
      </div>
      <div
        className="flex w-full flex-wrap items-center gap-3 sm:w-auto"
        data-testid={OPS_TEST_IDS.FILTERS.ACTIONS}
      >
        <div
          className="relative w-full min-w-0 sm:w-auto sm:min-w-[280px]"
          data-testid={OPS_TEST_IDS.FILTERS.SEARCH_GROUP}
        >
          {searchLabel ? (
            <label htmlFor={searchInputId} className="mb-1 block text-sm font-medium">
              {searchLabel}
            </label>
          ) : null}
          <div className="relative">
            <Search
              aria-hidden="true"
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"
            />
            <Input
              type="search"
              placeholder={searchPlaceholder}
              value={searchQuery}
              onChange={event => onSearchChange(event.target.value)}
              disabled={searchDisabled}
              className={
                appearance === 'bare'
                  ? 'min-h-11 bg-card pl-9 text-base text-foreground placeholder:text-muted-foreground focus-visible:ring-ring [@media(any-pointer:coarse)]:min-h-12 dark:placeholder:text-muted-300'
                  : 'pl-9 bg-background/50'
              }
              data-testid={searchInputTestId ?? OPS_TEST_IDS.FILTERS.SEARCH}
              id={searchInputId}
              aria-label={searchLabel ? undefined : searchPlaceholder}
            />
          </div>
        </div>
        {rightActions}
      </div>
    </div>
  );
}
