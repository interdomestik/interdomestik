'use client';

import { createContext, useContext, type ReactNode } from 'react';

const OfficeFormContext = createContext(false);

/**
 * Gives the page inside it the form of design standard 1.0 (docs/design/STANDARD.md) while other
 * admin pages keep theirs. Shared admin parts ask `useOfficeForm` which of the two they show.
 */
export function OfficeForm({
  children,
  isOn = true,
  className,
}: Readonly<{ children: ReactNode; isOn?: boolean; className?: string }>) {
  return (
    <OfficeFormContext.Provider value={isOn}>
      <div {...(isOn && { 'data-wp18-theme': 'admin', 'data-density': 'work', className })}>
        {children}
      </div>
    </OfficeFormContext.Provider>
  );
}

export function useOfficeForm(): boolean {
  return useContext(OfficeFormContext);
}
