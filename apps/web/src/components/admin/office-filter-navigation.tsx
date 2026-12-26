'use client';

import { createContext, useContext, useRef, type ReactNode, type RefObject } from 'react';

/** Asks the filter bar for a navigation; false when another one is still under way. */
type RequestFilter = (updates: Record<string, string | null>) => boolean;

const OfficeFilterContext = createContext<RefObject<RequestFilter | null> | null>(null);

/**
 * One owner for the address of a list. The page renders the filter bar and the list of stages beside
 * each other; the bar registers itself here, so that both use its one pending navigation.
 */
export function OfficeFilterNavigation({ children }: Readonly<{ children: ReactNode }>) {
  const owner = useRef<RequestFilter | null>(null);
  return <OfficeFilterContext.Provider value={owner}>{children}</OfficeFilterContext.Provider>;
}

export function useOfficeFilterOwner(): RefObject<RequestFilter | null> | null {
  return useContext(OfficeFilterContext);
}
