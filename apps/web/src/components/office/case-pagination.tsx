import styles from './office-form.module.css';

type PageLink = Readonly<{ href: string; label: string; testId?: string }>;

export function CasePagination({
  label,
  status,
  previous,
  next,
  testId,
  statusTestId,
}: Readonly<{
  label: string;
  status: string;
  previous?: PageLink;
  next?: PageLink;
  testId?: string;
  statusTestId?: string;
}>) {
  const links = [previous, next].filter(link => link !== undefined);
  if (links.length === 0) return null;
  return (
    <nav className={styles.pagination} aria-label={label} data-testid={testId}>
      <span data-office-page-status="" data-testid={statusTestId}>
        {status}
      </span>
      {links.map(({ href, label: linkLabel, testId: linkTestId }) => (
        <a key={href} href={href} data-testid={linkTestId}>
          {linkLabel}
        </a>
      ))}
    </nav>
  );
}
