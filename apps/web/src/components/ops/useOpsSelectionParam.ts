'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback } from 'react';

interface OpsSelectionOptions {
  paramName?: string;
  pushOnOpen?: boolean;
  shallow?: boolean; // Note: Next.js 13+ router.replace defaults to server roundtrip unless scroll: false or similar, but query params updates are usually client-side transitions.
}

export function useOpsSelectionParam(options?: OpsSelectionOptions) {
  const paramName = options?.paramName ?? 'selected';
  const pushOnOpen = options?.pushOnOpen ?? false;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const selectedId = searchParams.get(paramName);

  const setSelectedId = useCallback(
    (id: string | null) => {
      const params = new URLSearchParams(searchParams);
      if (id) {
        params.set(paramName, id);
      } else {
        params.delete(paramName);
      }
      const href = `${pathname}?${params.toString()}`;
      if (pushOnOpen && id && !selectedId) {
        router.push(href, { scroll: false });
      } else {
        router.replace(href, { scroll: false });
      }
    },
    [pathname, router, searchParams, paramName, pushOnOpen, selectedId]
  );

  const clearSelectedId = useCallback(() => {
    setSelectedId(null);
  }, [setSelectedId]);

  return {
    selectedId,
    setSelectedId,
    clearSelectedId,
  };
}
