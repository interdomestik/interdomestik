import type { ReactNode } from 'react';
import styles from './overview-workspace.module.css';

export default function AdminOverviewLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <div className={styles.workspace}>{children}</div>;
}
