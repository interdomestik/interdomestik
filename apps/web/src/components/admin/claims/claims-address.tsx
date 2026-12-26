'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

import { useResponsiveSearch, type SearchParamUpdates } from '@/hooks/use-responsive-search';
import {
  useSiblingNavigationCancel,
  type SiblingNavigationCancel,
} from '@/hooks/use-sibling-navigation-cancel';

const SEARCH_PARAM = 'search';
// Existing admin list sentinel: 'all' means "no filter". It keeps that meaning
// for the typed term too, so an 'all' search removes the param instead of
// committing a literal term.
const ALL_VALUE = 'all';

/** Admin claims param policy: drop pagination, honour the 'all' sentinel and
 * always land on the list view. Returns a query string with no leading '?'. */
function buildClaimsListQuery(currentParams: URLSearchParams, updates: SearchParamUpdates): string {
  const params = new URLSearchParams(currentParams.toString());

  params.delete('page');

  Object.entries(updates).forEach(([key, value]) => {
    if (value && value !== ALL_VALUE) {
      params.set(key, value);
    } else {
      params.delete(key);
    }
  });

  params.set('view', 'list');

  return params.toString();
}

/** The sentinel applies to the draft as well: typing 'all' clears the search. */
function normalizeClaimsTerm(draft: string): string {
  return draft === ALL_VALUE ? '' : draft;
}

/**
 * The address of the case list, held once for the filter bar and the list of stages, which the page
 * renders beside each other. Both show `shownValue`: the address, or the choice of the one navigation
 * that is pending now. The choice goes when that navigation ends, fails or is replaced.
 */
function useClaimsAddress() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [choice, setChoice] = useState<SearchParamUpdates | null>(null);

  // A new stage is a step of its own in the browser's history, as before; the other filters replace.
  const isStep = useRef(false);
  const navigate = useCallback(
    (query: string) => {
      const href = `${pathname}?${query}`;
      if (isStep.current) router.push(href);
      else router.replace(href, { scroll: false });
    },
    [pathname, router]
  );

  const { requestNavigation, cancelScheduledSearch, getPendingKind, ...search } =
    useResponsiveSearch({
      searchParams,
      searchKey: SEARCH_PARAM,
      pathname,
      navigate,
      normalizeTerm: normalizeClaimsTerm,
      buildQuery: buildClaimsListQuery,
    });
  if (choice && search.pendingKind !== 'filter') setChoice(null);

  // An actual sibling navigation owns the url from here: queued search work is dropped instead of
  // landing on top of the page the user just opened, and a pending choice is no longer the next one.
  const yieldToSibling = useCallback<SiblingNavigationCancel>(
    nextPendingKind => {
      setChoice(null);
      cancelScheduledSearch(nextPendingKind);
    },
    [cancelScheduledSearch]
  );
  useSiblingNavigationCancel(yieldToSibling);

  const choose = (updates: SearchParamUpdates, history: 'replace' | 'push' = 'replace') => {
    // Synchronous read: a second control clicked inside the same burst stays
    // blocked while the first filter navigation still owns the url.
    if (getPendingKind()) return;

    setChoice(updates);
    isStep.current = history === 'push';
    requestNavigation(updates, 'filter');
  };

  return {
    ...search,
    choose,
    shownValue: (name: string) =>
      choice && Object.hasOwn(choice, name) ? choice[name] : searchParams.get(name),
    hrefOf: (updates: SearchParamUpdates) => `?${buildClaimsListQuery(searchParams, updates)}`,
  };
}

const ClaimsAddressContext = createContext<ReturnType<typeof useClaimsAddress> | null>(null);

export function ClaimsAddressProvider({ children }: Readonly<{ children: ReactNode }>) {
  const address = useClaimsAddress();
  return <ClaimsAddressContext.Provider value={address}>{children}</ClaimsAddressContext.Provider>;
}

export function useClaimsAddressOwner() {
  const address = useContext(ClaimsAddressContext);
  if (!address) throw new Error('The case list filters need their ClaimsAddressProvider');
  return address;
}
