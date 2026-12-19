'use client';

import { createContext, useContext, type RefObject } from 'react';

/**
 * One queue row's detail control, shared inside that row only: the follow-up badge moves focus to
 * this row's toggle and names what it currently does. Plain state and a ref, no DOM lookup and no
 * effect, so a queue revealed again from a cached React Activity keeps working unchanged.
 */
export type SupportHandoffRowDetail = Readonly<{
  isOpen: boolean;
  setOpen: (open: boolean) => void;
  toggleRef: RefObject<HTMLButtonElement | null>;
}>;

export const SupportHandoffRowDetailContext = createContext<SupportHandoffRowDetail | null>(null);

export function useSupportHandoffRowDetail() {
  return useContext(SupportHandoffRowDetailContext);
}
