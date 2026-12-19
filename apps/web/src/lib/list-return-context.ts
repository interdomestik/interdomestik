/**
 * The list view (filters and page) a record was opened from, taken from this tab's own history:
 * the list->detail href never changes and nothing is stored. Only allow-listed enum filters and the
 * page travel back; free text (search) never does, so no typed value is ever carried.
 */

import { LOCALES } from '@/i18n/locales';

export type ListReturnPolicy = Readonly<{
  /** Params with a closed set of values, in canonical order. Any other value drops the param. */
  enums?: Readonly<Record<string, readonly string[]>>;
  /** Page param: digits only (at most four), carried only when above the first page. */
  pageParam?: string;
  /**
   * A view whose pages count from 0 (its first page is 0, so page=1 is its second page and is
   * carried). The view is read from the already allow-listed enum params. Default: pages from 1.
   */
  zeroBasedPagesWhen?: Readonly<{ param: string; value: string }>;
}>;

const MAX_RAW_LENGTH = 2048;

/** Rebuilds a canonical query from the allow-listed params only ('' when nothing is carried). */
export function sanitizeListQuery(raw: string, policy: ListReturnPolicy): string {
  if (raw.length > MAX_RAW_LENGTH) return '';
  const input = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw);
  const output = new URLSearchParams();

  for (const [name, allowed] of Object.entries(policy.enums ?? {})) {
    const value = input.get(name);
    if (value !== null && allowed.includes(value)) output.set(name, value);
  }
  if (policy.pageParam) {
    const page = input.get(policy.pageParam);
    const zeroBased = policy.zeroBasedPagesWhen ?? { param: '', value: '' };
    const firstPage = output.get(zeroBased.param) === zeroBased.value ? 0 : 1;
    if (page && /^\d{1,4}$/.test(page) && Number(page) > firstPage) {
      output.set(policy.pageParam, String(Number(page)));
    }
  }
  return output.toString();
}

// Linear string checks (no regular expressions): the path comes from browser history.
function withoutLocale(pathname: string): string {
  for (const locale of LOCALES) {
    const prefix = `/${locale}`;
    if (pathname === prefix) return '';
    if (pathname.startsWith(`${prefix}/`)) return pathname.slice(prefix.length);
  }
  return pathname;
}

/**
 * The locale-free route of a path, compared against the list and detail routes: the root is '/',
 * trailing slashes are dropped, and a path of slashes only ('//', '/sq//') is '' (matches nothing).
 */
export function routeOf(pathname: string): string {
  const route = withoutLocale(pathname) || '/';
  if (route.length <= 1) return route;
  let end = route.length;
  while (end > 0 && route[end - 1] === '/') end -= 1;
  return route.slice(0, end);
}

// A history entry's path with each segment decoded, so `case%3A42` and `case:42` are one claim.
// A malformed %-sequence keeps that segment as written (never throws, and matches no decoded id).
function decodedRouteOf(pathname: string): string {
  return routeOf(pathname)
    .split('/')
    .map(segment => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    })
    .join('/');
}

/** The slice of the Navigation API this reads (window.navigation). */
export type HistoryLike = Readonly<{
  currentEntry: Readonly<{ index: number; url: string | null }> | null;
  entries: () => ReadonlyArray<Readonly<{ url: string | null }>>;
}>;

/**
 * Walks this tab's history back from the current entry, skipping entries of this same detail route
 * (its own paging or sections). When the first other entry is the fixed list route, returns that
 * entry's allow-listed query; otherwise (a deep link, a new tab, another page) returns null.
 *
 * By design this is exactly where the browser's own Back would go: a detail URL pasted into a tab
 * whose previous entry is a filtered list returns to that list (allow-listed filters and page only).
 */
export function findOpenedFromListQuery(
  history: HistoryLike,
  target: Readonly<{
    listPath: string;
    detailPath: string;
    policy: ListReturnPolicy;
    origin: string;
  }>
): string | null {
  const current = history.currentEntry;
  if (!current || current.index < 0) return null;
  const entries = history.entries();
  const detail = routeOf(target.detailPath);

  for (let index = Math.min(current.index, entries.length) - 1; index >= 0; index -= 1) {
    const raw = entries[index]?.url;
    if (!raw) return null;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return null;
    }
    if (url.origin !== target.origin) return null;
    const route = decodedRouteOf(url.pathname);
    if (route === detail) continue;
    return route === routeOf(target.listPath)
      ? sanitizeListQuery(url.search, target.policy) || null
      : null;
  }
  return null;
}
