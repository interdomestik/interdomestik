import { ChevronDown, ListFilter, Search } from 'lucide-react';
import type { ReactNode } from 'react';

export function CaseFilterSearch({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div data-slot="filter-search">
      <Search aria-hidden="true" />
      {children}
    </div>
  );
}

export function CaseFilterLabel({ label, active }: Readonly<{ label: string; active: string[] }>) {
  return (
    <>
      <ListFilter aria-hidden="true" />
      <span>{active.length ? `${label}: ${active.join(' + ')}` : label}</span>
      <ChevronDown aria-hidden="true" />
    </>
  );
}
