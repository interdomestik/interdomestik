// An opaque id: no separators, no control characters, nothing a log line could be split on.
const OPAQUE_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** The id as given when it is opaque, else `unknown`: a record never stores free text as an id. */
export function opaqueId(value: unknown): string {
  return typeof value === 'string' && OPAQUE_ID.test(value) ? value : 'unknown';
}
