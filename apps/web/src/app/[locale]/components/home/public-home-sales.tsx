'use client';

import { createContext, useEffect, useRef, type ReactNode } from 'react';
import styles from './public-home.module.css';

/** The page's current sales switch, shared with the visitor's plans action. */
export const PublicHomeSales = createContext(false);

export function PublicHomeScope({
  children,
  salesOpen,
}: Readonly<{ children: ReactNode; salesOpen: boolean }>) {
  const scope = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reveal = () => {
      const target = document.getElementById(window.location.hash.slice(1));
      const row = target?.closest('details');
      if (!target || !row || row.open || !scope.current?.contains(row)) return;
      row.open = true;
      target.scrollIntoView();
    };

    // A hydrated navigation from sign-in can set the fragment without a document navigation.
    reveal();
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, []);

  return (
    <PublicHomeSales.Provider value={salesOpen}>
      <div ref={scope} className={styles.scope}>
        {children}
      </div>
    </PublicHomeSales.Provider>
  );
}
