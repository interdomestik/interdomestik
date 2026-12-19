'use client';

import { useEffect, useState } from 'react';

import {
  findOpenedFromListQuery,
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
  const [query, setQuery] = useState<string | null>(null);
  const { listPath, detailPath } = target;
  const policyKey = JSON.stringify(target.policy);

  useEffect(() => {
    const navigation = tabNavigation();
    if (!navigation) {
      setQuery(null);
      return;
    }
    // No addressable detail path (an unlinkable id): there is no list context to find.
    if (detailPath === null) {
      setQuery(null);
      return;
    }
    const policy = JSON.parse(policyKey) as ListReturnPolicy;
    const read = () =>
      setQuery(
        findOpenedFromListQuery(navigation, {
          listPath,
          detailPath,
          policy,
          origin: window.location.origin,
        })
      );
    read();
    navigation.addEventListener('currententrychange', read);
    return () => navigation.removeEventListener('currententrychange', read);
  }, [listPath, detailPath, policyKey]);

  return query;
}
