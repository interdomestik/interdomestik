'use client';

import { useEffect, useState } from 'react';

import {
  findOpenedFromListUrl,
  routeOf,
  sanitizeListQuery,
  type HistoryLike,
  type ListReturnPolicy,
} from '@/lib/list-return-context';

type NavigationLike = HistoryLike &
  Readonly<{
    addEventListener: (type: 'currententrychange', listener: () => void) => void;
    removeEventListener: (type: 'currententrychange', listener: () => void) => void;
  }>;

function tabNavigation(): NavigationLike | null {
  if (typeof window === 'undefined') return null;
  const navigation = (window as Window & { navigation?: Partial<NavigationLike> }).navigation;
  return navigation &&
    typeof navigation.entries === 'function' &&
    typeof navigation.addEventListener === 'function'
    ? (navigation as NavigationLike)
    : null;
}

/**
 * The allow-listed query of the list this detail was opened from in this tab, or null for the
 * plain list. Read after mount (server HTML and first paint use the plain list link) and again on
 * every history change; `detailPath` is the exact (encoded) path the list wrote, never decoded; without the Navigation API it is always null.
 */
export function useOpenedFromListQuery(
  target: Readonly<{ listPath: string; detailPath: string | null; policy: ListReturnPolicy }>
): string | null {
  const query = useOpenedFromListSearch(target);
  return query === null ? null : sanitizeListQuery(query, target.policy) || null;
}

/** Empty search means a matching list with no filters. Null means there was no list match. */
export function useOpenedFromListSearch({
  listPath,
  detailPath,
  fromReferrer = false,
}: Readonly<{ listPath: string; detailPath: string | null; fromReferrer?: boolean }>) {
  const [search, setSearch] = useState<string | null>(null);

  useEffect(() => {
    if (detailPath === null) {
      setSearch(null);
      return;
    }
    const navigation = tabNavigation();
    const origin = window.location.origin;
    if (!navigation) {
      setSearch(fromReferrer ? referrerSearch(origin, listPath, detailPath) : null);
      return;
    }

    const target = { listPath, detailPath, origin };
    const read = () => {
      const url = findOpenedFromListUrl(navigation, target);
      const newTabFromList = fromReferrer && navigation.currentEntry?.index === 0;
      setSearch(
        url?.search ?? (newTabFromList ? referrerSearch(origin, listPath, detailPath) : null)
      );
    };
    read();
    navigation.addEventListener('currententrychange', read);
    return () => navigation.removeEventListener('currententrychange', read);
  }, [listPath, detailPath, fromReferrer]);

  return search;
}

function referrerSearch(origin: string, listPath: string, detailPath: string) {
  // Restrict the fallback to the case this document actually loaded. A client navigation
  // to another case must not inherit an earlier full-page handoff referrer.
  const loaded = performance.getEntriesByType('navigation')[0];
  if (!loaded || !document.referrer) return null;
  const arrival = new URL(loaded.name);
  const from = new URL(document.referrer);
  return routeOf(arrival.pathname) === detailPath &&
    from.origin === origin &&
    routeOf(from.pathname) === listPath
    ? from.search
    : null;
}
