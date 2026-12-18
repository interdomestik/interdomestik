/**
 * Static child segments of the detail routes linked by opaque id. An id equal to one of them
 * would resolve to that static page (e.g. `/member/claims/new` is the creation page, not case
 * `new`). Kept in step with the app directory by link-path-segment.test.ts.
 */
export const STATIC_CHILD_SEGMENTS = {
  memberClaims: ['new'],
  adminUsers: [],
} as const satisfies Record<string, readonly string[]>;

/**
 * An opaque id as exactly one URL path segment of a link, or null when no link can reach it.
 *
 * encodeURIComponent keeps `/`, `?`, `#` and `%` inside the segment, but `.` and `..` stay as
 * they are, and URL parsing treats them (and their `%2E` spellings) as dot segments: `..` turns
 * `/member/claims/..` into `/member/`. An id equal to a static sibling route (`staticSiblings`)
 * would open that page instead. Such an id has no addressable detail URL, so callers render no
 * link instead of one that lands on another page.
 */
export function toLinkPathSegment(
  id: string,
  staticSiblings: readonly string[] = []
): string | null {
  const segment = encodeURIComponent(id);
  if (segment === '' || /^(?:\.|%2e){1,2}$/i.test(segment)) return null;
  return staticSiblings.includes(segment) ? null : segment;
}
