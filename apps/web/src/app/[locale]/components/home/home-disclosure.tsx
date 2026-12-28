import { ChevronDown, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './home-disclosure.module.css';

type Props = Readonly<{
  children: ReactNode;
  icon?: LucideIcon;
  label: string;
  plain?: boolean;
  summaryTestId?: string;
}>;

export function HomeDisclosure({ children, icon: Icon, label, plain, summaryTestId }: Props) {
  return (
    <details className={plain ? `${styles.disclosure} ${styles.plain}` : styles.disclosure}>
      <summary data-testid={summaryTestId} className={styles.summary}>
        {Icon ? <Icon size={18} aria-hidden="true" /> : null}
        <span>{label}</span>
        <ChevronDown size={18} aria-hidden="true" className={styles.chevron} />
      </summary>
      <div className={styles.disclosureBody}>{children}</div>
    </details>
  );
}
