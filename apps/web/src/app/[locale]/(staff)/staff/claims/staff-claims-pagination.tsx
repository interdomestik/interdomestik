import { OUTLINED_LINK } from '@/components/dashboard/member-portal-link-styles';

type PageLink = Readonly<{ href: string; label: string }>;

type Props = Readonly<{
  label: string;
  next?: PageLink;
  previous?: PageLink;
  status: string;
}>;

// Plain links, as the case-register pages use: a page change is a full navigation of the URL.
export function StaffClaimsPagination({ label, next, previous, status }: Props) {
  if (!previous && !next) return null;

  return (
    <nav
      aria-label={label}
      className="flex flex-wrap items-center justify-between gap-3"
      data-testid="staff-claims-pagination"
    >
      {previous ? (
        <a className={OUTLINED_LINK} data-testid="staff-claims-page-previous" href={previous.href}>
          {previous.label}
        </a>
      ) : (
        <span />
      )}
      <span className="text-sm text-muted-foreground" data-testid="staff-claims-page-status">
        {status}
      </span>
      {next ? (
        <a className={OUTLINED_LINK} data-testid="staff-claims-page-next" href={next.href}>
          {next.label}
        </a>
      ) : (
        <span />
      )}
    </nav>
  );
}
