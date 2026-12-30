// What every import screen does with an answer of its server actions. Pure; no request here.

/**
 * The tag every successful answer carries: opaque, bound to the live session, actor and role, and
 * used only to notice that they changed. An answer without one cannot be attributed, so it does not
 * count as a success.
 */
export type Viewed = Readonly<{ viewer: string }>;
export function viewerOf(data: object): Viewed['viewer'] | null {
  return 'viewer' in data && typeof data.viewer === 'string' && data.viewer ? data.viewer : null;
}

/** `lost`: no answer, or one that classifies nothing. After a dispatch it proves nothing. */
export type FailureCode = 'stale' | 'conflict' | 'refused' | 'unavailable' | 'invalid' | 'lost';
export type Failed = Readonly<{ status: 'failed'; code: FailureCode }>;

const CODES: ReadonlyMap<string, FailureCode> = new Map([
  ['IMPORT_PROOF_STALE', 'stale'],
  ['IMPORT_CONFLICT', 'conflict'],
  ['SERVICE_UNAVAILABLE', 'unavailable'],
  ['VALIDATION_ERROR', 'invalid'],
  ['NOT_FOUND', 'refused'],
  ['FORBIDDEN', 'refused'],
  ['UNAUTHORIZED', 'refused'],
  ['MISSING_TENANT', 'refused'],
]);
/** The server refused for certain, so what the screen shows may be out of date in every part. */
const DEFINITE: ReadonlySet<FailureCode> = new Set(['refused', 'conflict', 'stale']);
export const isDefinite = (code: FailureCode): boolean => DEFINITE.has(code);
export const LOST: Failed = { status: 'failed', code: 'lost' };
export const failed = (code: string | undefined): Failed => ({
  status: 'failed',
  code: CODES.get(code ?? '') ?? 'lost',
});
