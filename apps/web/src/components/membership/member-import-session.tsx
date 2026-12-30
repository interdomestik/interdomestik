'use client';

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

type SessionChange = Readonly<{
  /** Another session took over while the page was open. */
  changed: boolean;
  report: () => void;
}>;
const Session = createContext<SessionChange>({ changed: false, report: () => undefined });

/**
 * Stands around an import screen whose key is the signed-in person. Another person gets a new screen
 * with empty memory, so only this wrapper can still say why. It keeps one yes or no and nothing of
 * the earlier person: no name, file, list or identifier.
 */
export function MemberImportSession({
  children,
}: Readonly<{ children: ReactNode }>): React.JSX.Element {
  const [changed, setChanged] = useState(false);
  const report = useCallback(() => setChanged(true), []);
  // Told once: a page that the router hid and shows again does not repeat it.
  useLayoutEffect(() => () => setChanged(false), []);
  const value = useMemo(() => ({ changed, report }), [changed, report]);
  return <Session.Provider value={value}>{children}</Session.Provider>;
}
export const useMemberImportSession = (): SessionChange => useContext(Session);
