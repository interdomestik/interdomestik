'use client';

import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import styles from './support-handoffs-workspace.module.css';

const formId = 'staff-handoff-filter-form';

export function SupportHandoffFilterDisclosure({
  children,
  count,
  label,
}: Readonly<{ children: ReactNode; count: string | null; label: string }>) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <button
        type="button"
        className={styles.filterToggle}
        aria-controls={formId}
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
        data-testid="staff-support-handoffs-filter-toggle"
      >
        <span>{label}</span>
        <strong>{count}</strong>
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      <div
        id={formId}
        className={`${styles.filters} border p-4`}
        data-disclosed={open}
        data-testid="staff-support-handoffs-filters"
      >
        {children}
      </div>
    </div>
  );
}
