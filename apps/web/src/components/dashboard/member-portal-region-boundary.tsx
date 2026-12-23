import rows from './member-rows.module.css';
import styles from './member-task.module.css';

export type MemberPortalRegionCopy = Readonly<{
  empty: string;
  error: string;
  label: string;
  loading: string;
}>;

type BoundaryProps = Readonly<{
  copy: MemberPortalRegionCopy;
  state: 'empty' | 'error' | 'loading';
}> &
  Readonly<
    | { action: Readonly<{ href: string; label: string }>; locale: string }
    | { action?: undefined; locale?: string }
  >;

export function MemberPortalRegionBoundary({ action, copy, locale, state }: BoundaryProps) {
  const isLoading = state === 'loading';
  const settledRole = state === 'error' ? 'alert' : 'status';

  return (
    <div aria-busy={isLoading || undefined} className={styles.notice} data-region-state={state}>
      <h2 className={rows.groupTitle}>{copy.label}</h2>
      <p role={isLoading ? undefined : settledRole}>{copy[state]}</p>
      {isLoading && (
        <div aria-hidden="true" className={styles.bars}>
          <div />
          <div />
        </div>
      )}
      {action && (
        <a className={styles.retry} href={`/${locale}${action.href}`}>
          {action.label}
        </a>
      )}
    </div>
  );
}
