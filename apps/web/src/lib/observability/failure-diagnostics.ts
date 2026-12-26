import { classifyRetryError, type RetryErrorKind } from '@/lib/reliability/error-classifier';
import { safeExceptionType, safePostgresCode } from './sentry-error-labels';

// Finite lists on purpose: a pattern would let a file name or a token through as a "code".
const STORAGE_CLASSES = new Set(['StorageApiError', 'StorageError', 'StorageUnknownError']);
const CONNECTION_CODES = new Set([
  'CONNECTION_CLOSED',
  'CONNECTION_DESTROYED',
  'CONNECTION_ENDED',
  'CONNECT_TIMEOUT',
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
]);
const MAX_CHAIN = 4;

export type FailureDiagnostics = {
  kind: RetryErrorKind;
  name: string;
  code?: string;
  status?: number;
};

type ErrorShape = {
  cause?: unknown;
  code?: unknown;
  name?: unknown;
  status?: unknown;
  statusCode?: unknown;
};

function errorChain(error: unknown): ErrorShape[] {
  const chain: ErrorShape[] = [];
  let current = error;
  while (typeof current === 'object' && current !== null && chain.length < MAX_CHAIN) {
    const link: ErrorShape = current;
    chain.push(link);
    current = link.cause;
  }
  return chain;
}

function firstLabel<T>(
  chain: ErrorShape[],
  read: (link: ErrorShape) => T | undefined
): T | undefined {
  for (const link of chain) {
    const label = read(link);
    if (label !== undefined) return label;
  }
  return undefined;
}

/** The first class that says more than `Error`: Drizzle leaves the name of its wrapper unset. */
function className({ name }: ErrorShape): string | undefined {
  if (typeof name === 'string' && STORAGE_CLASSES.has(name)) return name;
  const known = safeExceptionType(name);
  return known === 'Error' ? undefined : known;
}

function failureCode({ code }: ErrorShape): string | undefined {
  return typeof code === 'string' && CONNECTION_CODES.has(code) ? code : safePostgresCode(code);
}

function httpErrorStatus({ status, statusCode }: ErrorShape): number | undefined {
  return [status, statusCode]
    .map(value => (typeof value === 'string' && /^\d{3}$/.test(value) ? Number(value) : value))
    .find(
      (value): value is number =>
        Number.isInteger(value) && Number(value) >= 400 && Number(value) < 600
    );
}

/**
 * What a server log may say about a failure: labels from finite lists and an HTTP status, never a
 * value the error brings along. An error that refuses to be read still gives a line.
 */
export function failureDiagnostics(error: unknown): FailureDiagnostics {
  try {
    const chain = errorChain(error);
    const code = firstLabel(chain, failureCode);
    const status = firstLabel(chain, httpErrorStatus);
    return {
      kind: classifyRetryError(error).kind,
      name: firstLabel(chain, className) ?? 'Error',
      ...(code === undefined ? {} : { code }),
      ...(status === undefined ? {} : { status }),
    };
  } catch {
    return { kind: 'unknown', name: 'UnknownError' };
  }
}
