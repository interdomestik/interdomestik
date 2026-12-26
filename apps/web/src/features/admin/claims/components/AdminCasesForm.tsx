'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';

import { OfficeForm } from '@/components/admin/office-form';

import styles from './admin-cases-form.module.css';

/**
 * The form of the case list. The Ops Center behind the same address and the case below it keep
 * their own until their slice.
 */
export function AdminCasesForm({ children }: Readonly<{ children: ReactNode }>) {
  const isList = /\/admin\/claims\/?$/.test(usePathname());
  const isOps = useSearchParams().get('view') === 'ops';

  return (
    <OfficeForm isOn={isList && !isOps} className={styles.form}>
      {children}
    </OfficeForm>
  );
}
