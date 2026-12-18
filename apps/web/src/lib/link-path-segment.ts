/**
 * An opaque id as exactly one URL path segment of a link, or null when no link can reach it.
 *
 * encodeURIComponent keeps `/`, `?`, `#` and `%` inside the segment, but `.` and `..` stay as
 * they are, and URL parsing treats them (and their `%2E` spellings) as dot segments: `..` turns
 * `/member/claims/..` into `/member/`. Such an id has no addressable detail URL, so callers
 * render no link instead of one that lands on another page.
 */
export function toLinkPathSegment(id: string): string | null {
  const segment = encodeURIComponent(id);
  return segment === '' || /^(?:\.|%2e){1,2}$/i.test(segment) ? null : segment;
}
