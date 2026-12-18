import { Link } from '@/i18n/routing';

type ListParams = Readonly<Record<string, string | string[] | undefined>>;

const PAGE_LINK =
  'inline-flex min-h-11 min-w-11 items-center rounded-lg px-3 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline';

/**
 * The same list with only the page changed. Like the lifecycle tabs, a page move drops the
 * pool anchor; every other list parameter stays as the server already read it.
 */
export function buildClaimsListPageHref(params: ListParams, page: number): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const single = Array.isArray(value) ? value[0] : value;
    if (single === undefined || key === 'page' || key === 'poolAnchor') continue;
    query.set(key, single);
  }
  if (page > 1) query.set('page', String(page));
  const search = query.toString();
  return search ? `/admin/claims?${search}` : '/admin/claims';
}

/** Previous/next for the admin claims list; the server owns page size and clamping. */
export function ClaimsListPagination({
  params,
  page,
  totalPages,
  labels,
}: Readonly<{
  params: ListParams;
  page: number;
  totalPages: number;
  labels: Readonly<{ previous: string; next: string; navigation: string }>;
}>) {
  // A page past the end (old link, narrowed filter) steps back to the last real page.
  const previous = page > 1 ? Math.max(1, Math.min(page - 1, totalPages)) : null;
  const next = page < totalPages ? page + 1 : null;
  if (previous === null && next === null) return null;
  return (
    <nav
      aria-label={labels.navigation}
      className="flex flex-wrap items-center gap-2"
      data-testid="admin-claims-pagination"
    >
      {previous !== null && (
        <Link
          className={PAGE_LINK}
          data-testid="admin-claims-page-previous"
          href={buildClaimsListPageHref(params, previous)}
          rel="prev"
        >
          {labels.previous}
        </Link>
      )}
      {next !== null && (
        <Link
          className={PAGE_LINK}
          data-testid="admin-claims-page-next"
          href={buildClaimsListPageHref(params, next)}
          rel="next"
        >
          {labels.next}
        </Link>
      )}
    </nav>
  );
}
