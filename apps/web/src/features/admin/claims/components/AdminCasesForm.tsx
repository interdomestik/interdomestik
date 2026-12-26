import type { ReactNode } from 'react';

import { OfficeForm } from '@/components/admin/office-form';

import styles from './admin-cases-form.module.css';

/** The form of the case list. The Ops Center behind the same address keeps its own until its slice. */
export function AdminCasesForm({
  view,
  children,
}: Readonly<{ view: string | string[] | undefined; children: ReactNode }>) {
  const shown = Array.isArray(view) ? view[0] : view;
  if (shown === 'ops') return children;
  return <OfficeForm className={styles.form}>{children}</OfficeForm>;
}
