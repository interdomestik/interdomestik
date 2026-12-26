import styles from '@/components/office/claims-filters.module.css';
import { Link } from '@/i18n/routing';
import type { MouseEvent } from 'react';

export type FilterOption = Readonly<{
  href: string;
  isActive: boolean;
  label: string;
  testId: string;
  value: string;
}>;

type Props = Readonly<{
  isPending: boolean;
  label: string;
  onNavigate: (event: MouseEvent<HTMLAnchorElement>, option: FilterOption) => void;
  options: readonly FilterOption[];
  testId: string;
}>;

export function StaffClaimsFilterGroup({ isPending, label, onNavigate, options, testId }: Props) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0" data-testid={testId}>
      <legend className="mb-2 p-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </legend>
      <div className={styles.tabs}>
        {options.map(option => {
          const isDisabled = isPending || option.isActive;
          return (
            <Link
              key={option.value}
              href={option.href}
              aria-current={option.isActive ? 'true' : undefined}
              aria-disabled={isDisabled ? 'true' : undefined}
              className={styles.tab}
              onClick={event => onNavigate(event, option)}
              prefetch={false}
              data-testid={option.testId}
              tabIndex={isDisabled ? -1 : undefined}
            >
              <span className="min-w-0">{option.label}</span>
            </Link>
          );
        })}
      </div>
    </fieldset>
  );
}
