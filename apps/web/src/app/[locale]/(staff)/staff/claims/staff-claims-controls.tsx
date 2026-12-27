'use client';

import { OUTLINED_LINK } from '@/components/dashboard/member-portal-link-styles';
import { CaseFilterLabel, CaseFilterSearch } from '@/components/office/case-filter-controls';
import officeStyles from '@/components/office/claims-filters.module.css';
import { isPrimaryNavigationClick } from '@/lib/primary-navigation-click';
import { Link, useRouter } from '@/i18n/routing';
import type { FormEvent, MouseEvent, ReactNode } from 'react';
import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition } from 'react';

import { StaffClaimsFilterGroup, type FilterOption } from './staff-claims-filter-group';
import styles from './staff-queue-workspace.module.css';

type HiddenField = Readonly<{
  name: string;
  value: string;
}>;

type Props = Readonly<{
  assignmentFilterLabel: string;
  assignmentOptions: readonly FilterOption[];
  children?: ReactNode;
  clearSearchHref?: string;
  clearSearchLabel: string;
  currentSearch?: string;
  diasporaFilterLabel: string;
  diasporaOptions: readonly FilterOption[];
  filtersLabel: string;
  formAction: string;
  hiddenFields: readonly HiddenField[];
  overview?: ReactNode;
  visibleResults?: ReactNode;
  pendingFilterLabel: string;
  pendingSearchLabel: string;
  searchInputLabel: string;
  searchLabel: string;
  searchPlaceholder: string;
  showDefaultAssignment?: boolean;
  statusFilterLabel: string;
  statusOptions: readonly FilterOption[];
}>;

type PendingKind = 'filter' | 'search';

export function StaffClaimsControls({
  assignmentFilterLabel,
  assignmentOptions,
  children,
  clearSearchHref,
  clearSearchLabel,
  currentSearch,
  diasporaFilterLabel,
  diasporaOptions,
  filtersLabel,
  formAction,
  hiddenFields,
  overview,
  visibleResults,
  pendingFilterLabel,
  pendingSearchLabel,
  searchInputLabel,
  searchLabel,
  searchPlaceholder,
  showDefaultAssignment = false,
  statusFilterLabel,
  statusOptions,
}: Props) {
  const router = useRouter();
  const id = useId();
  const searchId = `${id}-search`;
  const searchInputRef = useRef<HTMLInputElement>(null);
  const groupId = `${id}-filters`;
  const [isOpen, setIsOpen] = useState(false);
  // A list cannot act before React listens to it, so it waits for that.
  const [isHydrated, setIsHydrated] = useState(false);
  useEffect(() => setIsHydrated(true), []);
  // The one choice on its way; every other list shows what the address says.
  const [chosen, setChosen] = useState<Readonly<{ group: string; value: string }> | null>(null);

  // The router runs the navigation inside this transition, so isPending stays
  // true until the destination tree commits (or a history traversal supersedes
  // it). It is the only signal that releases the controls; no timer does.
  const [isNavigationPending, startTransition] = useTransition();
  const [pendingKind, setPendingKind] = useState<PendingKind | null>(null);
  // Synchronous owner claim: a duplicate activation in the same event turn runs
  // before isPending re-renders, so it has to see the claim immediately.
  const navigationOwnerRef = useRef(false);

  useLayoutEffect(() => {
    // Released in the commit that settles the transition, before the browser
    // can deliver the next activation.
    if (!isNavigationPending) {
      navigationOwnerRef.current = false;
    }
  });

  const activePendingKind = isNavigationPending ? pendingKind : null;
  const controlsBusy = activePendingKind !== null;

  function navigateTo(href: string, kind: PendingKind) {
    navigationOwnerRef.current = true;
    setPendingKind(kind);
    startTransition(() => {
      router.push(href);
    });
  }

  function buildSearchHref(search: string) {
    const params = new URLSearchParams();

    for (const field of hiddenFields) {
      params.set(field.name, field.value);
    }

    if (search) {
      params.set('search', search);
    }

    const query = params.toString();
    return query ? `/staff/claims?${query}` : '/staff/claims';
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    if (event.defaultPrevented || navigationOwnerRef.current) {
      event.preventDefault();
      return;
    }

    event.preventDefault();
    const rawSearch = new FormData(event.currentTarget).get('search');
    const href = buildSearchHref(typeof rawSearch === 'string' ? rawSearch.trim() : '');
    // The committed canonical query already shows this result; pushing it again
    // would only produce busy feedback for a navigation that changes nothing.
    if (href === buildSearchHref(currentSearch ?? '')) {
      return;
    }

    navigateTo(href, 'search');
  }

  function chooseFilter(group: string, option: FilterOption) {
    if (navigationOwnerRef.current || option.isActive) return;

    setChosen({ group, value: option.value });
    navigateTo(option.href, 'filter');
  }

  function handleClearSearch(event: MouseEvent<HTMLAnchorElement>, href: string) {
    if (event.defaultPrevented || !isPrimaryNavigationClick(event)) return;

    event.preventDefault();
    if (navigationOwnerRef.current) return;

    // The input is uncontrolled so drafts survive history traversal; an explicit clear empties it.
    const input = searchInputRef.current;
    if (input) {
      input.value = '';
      input.focus();
    }
    navigateTo(href, 'filter');
  }

  const activeFilters = [assignmentOptions, statusOptions, diasporaOptions].flatMap(
    (options, index) =>
      options
        .filter(
          option =>
            option.isActive && (option.value !== 'all' || (index === 0 && showDefaultAssignment))
        )
        .map(option => option.label)
  );
  const pendingValue = (group: string) =>
    controlsBusy && chosen?.group === group ? chosen.value : undefined;
  const pendingLabel = activePendingKind === 'search' ? pendingSearchLabel : pendingFilterLabel;

  return (
    <section
      aria-busy={controlsBusy ? 'true' : undefined}
      className={styles.controls}
      data-testid="staff-claims-filters"
    >
      <div data-slot="filter-bar" className={`${officeStyles.bar} ${officeStyles.joined}`}>
        {overview}
        <form
          action={formAction}
          data-testid="staff-claims-search-form"
          method="get"
          role="search"
          onSubmit={handleSearchSubmit}
        >
          {hiddenFields.map(field => (
            <input key={field.name} type="hidden" name={field.name} value={field.value} />
          ))}
          <label className={overview ? styles.searchLabel : 'sr-only'} htmlFor={searchId}>
            {searchInputLabel}
          </label>
          <div
            className={`${officeStyles.searchFields} flex min-w-0 flex-col gap-2 md:flex-row md:flex-wrap md:items-start`}
          >
            <CaseFilterSearch>
              <input
                type="search"
                id={searchId}
                name="search"
                ref={searchInputRef}
                defaultValue={currentSearch}
                placeholder={searchPlaceholder}
                data-testid="staff-claims-search-input"
              />
              <div className={`${officeStyles.searchActions} flex flex-wrap gap-2`}>
                <button
                  disabled={controlsBusy}
                  className={`${OUTLINED_LINK} scroll-my-24 disabled:cursor-not-allowed`}
                  type="submit"
                  data-testid="staff-claims-search-submit"
                >
                  {searchLabel}
                </button>
                {currentSearch && clearSearchHref && (
                  <Link
                    href={clearSearchHref}
                    aria-disabled={controlsBusy ? 'true' : undefined}
                    className={`${OUTLINED_LINK} scroll-my-24`}
                    onClick={event => handleClearSearch(event, clearSearchHref)}
                    prefetch={false}
                    tabIndex={controlsBusy ? -1 : undefined}
                  >
                    {clearSearchLabel}
                  </Link>
                )}
              </div>
            </CaseFilterSearch>
          </div>
        </form>
        {visibleResults && (
          <p className={styles.visibleResults} aria-hidden="true">
            {visibleResults}
          </p>
        )}
        <button
          type="button"
          data-slot="filter-toggle"
          data-active={activeFilters.length ? '' : undefined}
          data-testid="staff-claims-filters-toggle"
          aria-expanded={isOpen}
          aria-controls={groupId}
          onClick={() => setIsOpen(current => !current)}
        >
          <CaseFilterLabel label={filtersLabel} active={activeFilters} />
        </button>
        <div id={groupId} data-slot="filter-group" data-open={isOpen ? '' : undefined}>
          <StaffClaimsFilterGroup
            disabled={!isHydrated}
            isPending={controlsBusy}
            label={assignmentFilterLabel}
            onChoose={option => chooseFilter('assignment', option)}
            options={assignmentOptions}
            pendingValue={pendingValue('assignment')}
            testId="staff-claims-assignment-filters"
          />
          <StaffClaimsFilterGroup
            disabled={!isHydrated}
            isPending={controlsBusy}
            label={statusFilterLabel}
            onChoose={option => chooseFilter('status', option)}
            options={statusOptions}
            pendingValue={pendingValue('status')}
            testId="staff-claims-status-filters"
          />
          <StaffClaimsFilterGroup
            disabled={!isHydrated}
            isPending={controlsBusy}
            label={diasporaFilterLabel}
            onChoose={option => chooseFilter('diaspora', option)}
            options={diasporaOptions}
            pendingValue={pendingValue('diaspora')}
            testId="staff-claims-diaspora-filters"
          />
        </div>
      </div>
      {controlsBusy && (
        <output className="type-label" data-testid="staff-claims-pending">
          {pendingLabel}
        </output>
      )}
      <div className={styles.board}>{children}</div>
    </section>
  );
}
