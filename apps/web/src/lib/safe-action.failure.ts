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
export type RefusalMark = LookupSubject | true;
const markedAnswers = new WeakMap<object, { answer: unknown; mark: RefusalMark }>();

/**
 * Carry the lookup subject of a refusal beside the handler's answer. The returned value is an opaque
 * envelope: return it from the handler and do not read it. The answer itself is neither changed nor
 * copied, so the caller gets the handler's own object and requests may share one failure.
 */
export function markTargetRefused<T extends { error: string }>(
  failure: T,
  subject?: LookupSubject
): T {
  const mark = subject ? { type: subject.type, id: opaqueId(subject.id) } : true;
  const envelope = Object.freeze(Object.create(null)) as T;
  markedAnswers.set(envelope, { answer: openAnswer(failure).answer, mark });
  return envelope;
}

/** Every wrapper opens the handler's answer before it reads anything of it. */
export function openAnswer(given: unknown): { answer: unknown; mark?: RefusalMark } {
  const marked = typeof given === 'object' && given !== null ? markedAnswers.get(given) : undefined;
  return marked ?? { answer: given };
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

/**
 * True for a failure and for the envelope of a marked one, so a wrapper that only asks and hands the
 * value on never loses the mark. Who reads `code` or `error` opens it first.
 */
export function isActionFailure(value: unknown): value is ActionFailure {
  const { answer } = openAnswer(value);
  return (
    typeof answer === 'object' &&
    answer !== null &&
    (answer as Record<symbol, unknown>)[FAILURE_BRAND] === true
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
