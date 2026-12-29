'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useLayoutEffect, useRef } from 'react';

interface OpsSelectionOptions {
  paramName?: string;
  pushOnOpen?: boolean;
  shallow?: boolean; // Note: Next.js 13+ router.replace defaults to server roundtrip unless scroll: false or similar, but query params updates are usually client-side transitions.
}

type DrawerEntry = {
  pathname: string;
  listQuery: string;
  openingId: string;
  phase: 'opening' | 'open' | 'closing';
  returnQuery?: string;
};

type ListRestore = { pathname: string; listQuery: string; returnQuery: string };

function withoutSelection(query: string, paramName: string) {
  const params = new URLSearchParams(query);
  params.delete(paramName);
  return params.toString();
}

function currentQuery() {
  return new URLSearchParams(window.location.search).toString();
}

function observedEntry(entry: DrawerEntry | null, pathname: string, selectedId: string | null) {
  if (entry?.pathname !== pathname || !selectedId) return null;
  return entry.phase === 'opening' && entry.openingId !== selectedId ? null : entry;
}

function isOpeningFrom(entry: DrawerEntry | null, pathname: string, query: string) {
  return entry?.phase === 'opening' && entry.pathname === pathname && entry.listQuery === query;
}

function restoreAfterBack(
  entry: DrawerEntry | null,
  drawerQuery: string,
  paramName: string
): ListRestore | null {
  // Only the exact list this drawer came from can receive its filters.
  if (entry?.pathname !== window.location.pathname || entry.listQuery !== currentQuery()) {
    return null;
  }
  const returnQuery = entry.returnQuery ?? withoutSelection(drawerQuery, paramName);
  return returnQuery === entry.listQuery
    ? null
    : { pathname: entry.pathname, listQuery: entry.listQuery, returnQuery };
}

export function useOpsSelectionParam(options?: OpsSelectionOptions) {
  const paramName = options?.paramName ?? 'selected';
  const pushOnOpen = options?.pushOnOpen ?? false;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const selectedId = searchParams.get(paramName);
  const query = searchParams.toString();
  const entry = useRef<DrawerEntry | null>(null);
  const restore = useRef<ListRestore | null>(null);

  useLayoutEffect(() => {
    if (!pushOnOpen) {
      entry.current = null;
      restore.current = null;
      return;
    }

    const owned = observedEntry(entry.current, pathname, selectedId);
    if (owned?.phase === 'opening') owned.phase = 'open';
    // An unchanged list can still be waiting for the first push to publish.
    if (!owned && !isOpeningFrom(entry.current, pathname, query)) entry.current = null;

    const destination = restore.current;
    if (destination?.pathname === pathname && destination.listQuery === query) {
      restore.current = null;
      // Replace the restored list after Next acknowledges the traversal.
      router.replace(`${pathname}?${destination.returnQuery}`, { scroll: false });
    }

    const onPopState = () => {
      const leaving = observedEntry(entry.current, pathname, selectedId);
      entry.current = null;
      restore.current = restoreAfterBack(leaving, query, paramName);
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [paramName, pathname, pushOnOpen, query, router, selectedId]);

  const backToList = useCallback(
    (returnQuery: string): boolean => {
      if (!pushOnOpen || !selectedId) return false;
      // Back can move the address before Next publishes the list to React.
      if (new URLSearchParams(window.location.search).get(paramName) !== selectedId) return true;
      const owned = observedEntry(entry.current, pathname, selectedId);
      if (!owned) return false;
      if (owned.phase !== 'closing') {
        owned.phase = 'closing';
        owned.returnQuery = returnQuery;
        router.back();
      }
      return true;
    },
    [paramName, pathname, pushOnOpen, router, selectedId]
  );

  const setSelectedId = useCallback(
    (id: string | null) => {
      const params = new URLSearchParams(query);
      if (id) {
        params.set(paramName, id);
      } else {
        params.delete(paramName);
      }
      const nextQuery = params.toString();
      if (!id && backToList(nextQuery)) return;
      const href = `${pathname}?${nextQuery}`;
      if (pushOnOpen && id && !selectedId) {
        if (isOpeningFrom(entry.current, pathname, query)) return;
        entry.current = { pathname, listQuery: query, openingId: id, phase: 'opening' };
        router.push(href, { scroll: false });
      } else {
        router.replace(href, { scroll: false });
      }
    },
    [backToList, paramName, pathname, pushOnOpen, query, router, selectedId]
  );

  const clearSelectedId = useCallback(() => {
    setSelectedId(null);
  }, [setSelectedId]);

  return {
    selectedId,
    setSelectedId,
    clearSelectedId,
    backToList,
  };
}
