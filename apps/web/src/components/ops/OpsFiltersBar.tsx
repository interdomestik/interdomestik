'use client';

import { Button, Input } from '@interdomestik/ui';
import { Search } from 'lucide-react';
import Link from 'next/link';
import type { MouseEvent, ReactNode } from 'react';
import office from '@/components/office/claims-filters.module.css';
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
  searchInputTestId?: string;
  rightActions?: ReactNode;
  className?: string;
  isPending?: boolean;
  searchDisabled?: boolean;
  appearance?: 'office';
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
  searchInputTestId,
  rightActions,
  className,
  isPending = false,
  searchDisabled = false,
  appearance,
}: Readonly<OpsFiltersBarProps>) {
  const standard = appearance === 'office';
  const tabClass = standard ? office.tab : 'gap-2';
  const containerClasses = [
    standard
      ? 'grid min-w-0 gap-[var(--sp-3)]'
      : 'flex min-w-0 flex-col sm:flex-row sm:flex-wrap items-start sm:items-center justify-between gap-4 p-4 rounded-lg border border-white/5 bg-card/30 backdrop-blur-sm',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={containerClasses} data-testid={OPS_TEST_IDS.FILTERS.BAR}>
      <div
        className={standard ? office.tabs : 'flex w-full flex-wrap gap-2 sm:w-auto'}
        data-testid={OPS_TEST_IDS.FILTERS.TABS}
      >
        {tabs.map(tab => {
          const isActive = tab.id === activeTab;
          const tabVariant = () => {
            if (standard) {
              return 'ghost';
            }
            if (isActive) {
              return 'default';
            }
            return 'outline';
          };
          const variant = tabVariant();

          return tab.href ? (
            <Button key={tab.id} asChild variant={variant} size="sm" className={tabClass}>
              <Link
                href={tab.href}
                scroll={false}
                prefetch={false}
                data-testid={tab.testId ?? OPS_TEST_IDS.FILTERS.TAB(tab.id)}
                aria-disabled={isPending || isActive || undefined}
                aria-current={standard && isActive ? true : undefined}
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
                {!standard && tab.icon}
                {tab.label}
              </Link>
            </Button>
          ) : (
            <Button
              key={tab.id}
              variant={variant}
              size="sm"
              type="button"
              disabled={isPending || isActive}
              aria-current={standard && isActive ? true : undefined}
              onClick={event => {
                event.preventDefault();

                if (isPending || isActive) {
                  return;
                }

                onTabChange(tab.id);
              }}
              className={tabClass}
              data-testid={tab.testId ?? OPS_TEST_IDS.FILTERS.TAB(tab.id)}
            >
              {!standard && tab.icon}
              {tab.label}
            </Button>
          );
        })}
      </div>
      <div
        className={standard ? office.bar : 'flex w-full flex-wrap items-center gap-3 sm:w-auto'}
        data-slot={standard ? 'filter-bar' : undefined}
        data-testid={OPS_TEST_IDS.FILTERS.ACTIONS}
      >
        <div
          className={
            standard
              ? `relative ${office.search}`
              : 'relative w-full min-w-0 sm:w-auto sm:min-w-[280px]'
          }
          data-testid={OPS_TEST_IDS.FILTERS.SEARCH_GROUP}
        >
          <Search
            className={
              standard
                ? 'absolute text-muted-foreground'
                : 'absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground'
            }
          />
          <Input
            type="search"
            placeholder={searchPlaceholder}
            value={searchQuery}
            onChange={event => onSearchChange(event.target.value)}
            disabled={searchDisabled}
            className="pl-9 bg-background/50"
            data-testid={searchInputTestId ?? OPS_TEST_IDS.FILTERS.SEARCH}
            aria-label={searchPlaceholder}
          />
        </div>
        {rightActions}
      </div>
    </div>
  );
}
