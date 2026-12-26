'use client';

import {
  createContext,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';

type FilterUpdates = Readonly<Record<string, string | null>>;

interface OfficeFilterOwner {
  /** Set by the filter bar: asks for a navigation, refused while another one is under way. */
  request: RefObject<((updates: Record<string, string | null>) => void) | null>;
  /** What the bar has on its way; null as soon as its own pending state ends, for any reason. */
  onItsWay: FilterUpdates | null;
  setOnItsWay: (updates: FilterUpdates | null) => void;
}

const OfficeFilterContext = createContext<OfficeFilterOwner | null>(null);

/**
 * One owner for the address of a list. The page renders the filter bar and the list of stages beside
 * each other; the bar registers itself here. It alone knows what is pending, so the stage keeps no
 * copy of its own that could outlive a navigation.
 */
export function OfficeFilterNavigation({ children }: Readonly<{ children: ReactNode }>) {
  const request = useRef<OfficeFilterOwner['request']['current']>(null);
  const [onItsWay, setOnItsWay] = useState<FilterUpdates | null>(null);
  const owner = useMemo(() => ({ request, onItsWay, setOnItsWay }), [onItsWay]);
  return <OfficeFilterContext.Provider value={owner}>{children}</OfficeFilterContext.Provider>;
}

export function useOfficeFilterOwner(): OfficeFilterOwner | null {
  return useContext(OfficeFilterContext);
}
