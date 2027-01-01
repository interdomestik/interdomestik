import { ACCESSOR, ownValue } from './safe-action.check-def';
import { opaqueId } from './opaque-id';
import {
  isRefusalCode,
  type ActionError,
  type RecordedSubject,
  type RefusalCode,
} from './safe-action.types';

// A failure is recognised by this module-private brand, never by its shape: a plain object with
// `success: false` returned by a handler is data (DUP-02), not a failure.
const FAILURE_BRAND: unique symbol = Symbol('safe-action.failure');

type LookupSubject = Extract<RecordedSubject, { id: string }>;
type RefusalMark = LookupSubject | true;
const refusalMarks = new WeakMap<object, RefusalMark>();

/**
 * Carry the lookup subject privately on either result shape. The mark belongs to one answer: it goes
 * on a copy, so requests that share one failure object cannot take or overwrite each other's target.
 * Call it inside the handler and return its result.
 */
export function markTargetRefused<T extends { error: string }>(
  failure: T,
  subject?: LookupSubject
): T {
  const marked: T = Object.create(
    Object.getPrototypeOf(failure),
    Object.getOwnPropertyDescriptors(failure)
  );
  if (Object.isFrozen(failure)) Object.freeze(marked);
  refusalMarks.set(marked, subject ? { type: subject.type, id: opaqueId(subject.id) } : true);
  return marked;
}

/** The finalizer takes the mark off the result, so no caller of the action can read it. */
export function takeRefusalMark(value: unknown): RefusalMark | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const mark = refusalMarks.get(value);
  refusalMarks.delete(value);
  return mark;
}

export type ActionFailureOptions = {
  issues?: Record<string, string>;
  /** Record the refusal under its own code but answer as NOT_FOUND (no existence oracle). */
  conceal?: 'NOT_FOUND';
  /** Set only by trusted policy code, never from a lookup of the foreign row. */
  reason?: 'cross_tenant';
  retryAfter?: number;
};

export type ActionFailure = Readonly<{
  [FAILURE_BRAND]: true;
  code: string;
  error: string;
  issues?: Record<string, string>;
  conceal?: 'NOT_FOUND';
  reason?: 'cross_tenant';
  retryAfter?: number;
}>;

const MESSAGE_ENTRIES = [
  ['UNAUTHORIZED', 'Unauthorized'],
  ['MISSING_TENANT', 'Missing tenant context'],
  ['FORBIDDEN', 'Forbidden'],
  ['NOT_FOUND', 'Not found'],
  ['CONFLICT', 'Conflict'],
  ['PAYLOAD_TOO_LARGE', 'Payload too large'],
  ['UNSUPPORTED_MEDIA_TYPE', 'Unsupported media type'],
  ['VALIDATION_ERROR', 'Invalid input'],
  ['RATE_LIMITED', 'Too many requests'],
  ['SERVICE_UNAVAILABLE', 'Service unavailable'],
  ['INTERNAL_SERVER_ERROR', 'Internal Server Error'],
] as const;

export const FAILURE_CODES = Object.freeze(MESSAGE_ENTRIES.map(([code]) => code));
export type FailureCode = (typeof FAILURE_CODES)[number] | RefusalCode;

export function refusalCodeFor(
  code: unknown,
  mark: RefusalMark | undefined,
  counted: boolean,
  mandatory = false
): FailureCode | undefined {
  if (isRefusalCode(code)) return code;
  if (counted && (code === 'NOT_FOUND' || mark)) return 'NOT_FOUND';
  if (mandatory) return FAILURE_CODES.find(key => key === code) ?? 'INTERNAL_SERVER_ERROR';
  return undefined;
}

const DEFAULT_MESSAGES: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(MESSAGE_ENTRIES)
);

export function defaultFailureMessage(code: string): string {
  // Own keys only: a code named like an Object.prototype member gets the fallback (r3 B17).
  return Object.hasOwn(DEFAULT_MESSAGES, code) ? DEFAULT_MESSAGES[code] : 'Request failed';
}

export function actionFailure(
  code: string,
  error?: string,
  options: ActionFailureOptions = {}
): ActionFailure {
  if (options.conceal && !isRefusalCode(code)) {
    throw new TypeError(`actionFailure: conceal is only allowed for a refusal code, got ${code}`);
  }
  return Object.freeze({
    [FAILURE_BRAND]: true as const,
    code,
    error: error ?? defaultFailureMessage(code),
    ...(options.issues ? { issues: options.issues } : {}),
    ...(options.conceal ? { conceal: options.conceal } : {}),
    ...(options.reason ? { reason: options.reason } : {}),
    ...(options.retryAfter === undefined ? {} : { retryAfter: options.retryAfter }),
  });
}

export function isActionFailure(value: unknown): value is ActionFailure {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Record<symbol, unknown>)[FAILURE_BRAND] === true
  );
}

export function copyFailure(outcome: unknown, code: string, error: string): ActionFailure {
  const options: ActionFailure = Object.assign(Object.create(null), {
    code,
    error,
    [FAILURE_BRAND]: true,
  });
  for (const key of ['conceal', 'issues', 'retryAfter'] as const) {
    const value = ownValue(outcome, key);
    if (value !== undefined && value !== ACCESSOR) Object.assign(options, { [key]: value });
  }
  return options;
}

/** The answer the caller sees; a concealed refusal answers as NOT_FOUND. */
export function toActionError(failure: ActionFailure): ActionError {
  if (failure.conceal === 'NOT_FOUND') {
    return { success: false, error: defaultFailureMessage('NOT_FOUND'), code: 'NOT_FOUND' };
  }
  return {
    success: false,
    error: failure.error,
    code: failure.code,
    ...(failure.issues ? { issues: failure.issues } : {}),
    ...(failure.retryAfter === undefined ? {} : { retryAfter: failure.retryAfter }),
  };
}
