import { describePublicReplyFailure } from './messages/send-error';

/** The name and code of an error, without its message, parameters or provider text. */
export { describePublicReplyFailure as describeServerError } from './messages/send-error';

export function reportServerError(message: string, error: unknown) {
  // Database and provider errors can contain parameters, recipient addresses and message bodies.
  console.error(message, new Error(message, { cause: describePublicReplyFailure(error) }));
}

const ERROR_NAMES = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'AbortError',
  'TimeoutError',
  'StorageApiError',
  'StorageUnknownError',
  'PostgresError',
  'DrizzleQueryError',
]);

// PostgreSQL Appendix A, SQLSTATE error classes.
const SQLSTATE_CLASSES = new Set([
  '00',
  '01',
  '02',
  '03',
  '08',
  '09',
  '0A',
  '0B',
  '0F',
  '0L',
  '0P',
  '0Z',
  '10',
  '20',
  '21',
  '22',
  '23',
  '24',
  '25',
  '26',
  '27',
  '28',
  '2B',
  '2D',
  '2F',
  '34',
  '38',
  '39',
  '3B',
  '3D',
  '3F',
  '40',
  '42',
  '44',
  '53',
  '54',
  '55',
  '57',
  '58',
  '72',
  'F0',
  'HV',
  'P0',
  'XX',
]);

const NETWORK_CODES = new Set([
  'EADDRINUSE',
  'EADDRNOTAVAIL',
  'EAI_AGAIN',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTDOWN',
  'EHOSTUNREACH',
  'ENETDOWN',
  'ENETRESET',
  'ENETUNREACH',
  'ENOTCONN',
  'ENOTFOUND',
  'EPIPE',
  'ETIMEDOUT',
]);

function readErrorData(error: object, key: string): unknown {
  try {
    let owner: object | null = error;
    for (let depth = 0; owner !== null && owner !== Object.prototype && depth < 8; depth++) {
      const field = Object.getOwnPropertyDescriptor(owner, key);
      if (field) return field.value;
      owner = Object.getPrototypeOf(owner);
    }
  } catch {
    // Exotic objects can throw during inspection. No classification is available.
  }
  return undefined;
}

function httpErrorStatus(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 400 && value <= 599) {
    return value;
  }
  return undefined;
}

function safeErrorCode(error: object): string | number | undefined {
  const code = readErrorData(error, 'code');
  if (
    typeof code === 'string' &&
    (NETWORK_CODES.has(code) ||
      (/^[A-Z0-9]{5}$/.test(code) && SQLSTATE_CLASSES.has(code.slice(0, 2))))
  ) {
    return code;
  }
  return (
    httpErrorStatus(code) ??
    httpErrorStatus(readErrorData(error, 'status')) ??
    httpErrorStatus(readErrorData(error, 'statusCode'))
  );
}

export function safeErrorClass(error: unknown): { name: string; code?: string | number } {
  if (typeof error !== 'object' || error === null) return { name: 'other' };

  const rawName = readErrorData(error, 'name');
  const name = typeof rawName === 'string' && ERROR_NAMES.has(rawName) ? rawName : 'other';
  const code = safeErrorCode(error);
  return code === undefined ? { name } : { name, code };
}
