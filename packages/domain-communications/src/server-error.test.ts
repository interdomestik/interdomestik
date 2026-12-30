import { describe, expect, it, vi } from 'vitest';
import { safeErrorClass } from './server-error';

describe('safeErrorClass', () => {
  it.each([
    { name: 'ArtaDemi', code: 'TOKEN_070123456' },
    { name: 'StorageApiErrorWithDetails', code: '23PII0' },
    { name: 'storageapierror', code: 'ZZ123' },
    { name: 'TypeError extra', code: 'EHOSTUNREACH_070123456' },
    { name: 'other', status: '503' },
    { name: 'other', status: 499.5, statusCode: 399, code: 600 },
  ])('omits unclassified text or numbers %#', error => {
    expect(safeErrorClass(error)).toEqual({ name: 'other' });
  });

  it.each([
    [new Error('provider text'), { name: 'Error' }],
    [new TypeError('provider text'), { name: 'TypeError' }],
    [new RangeError('provider text'), { name: 'RangeError' }],
    [
      { name: 'AbortError', code: 'ECONNRESET' },
      { name: 'AbortError', code: 'ECONNRESET' },
    ],
    [
      { name: 'TimeoutError', code: 504 },
      { name: 'TimeoutError', code: 504 },
    ],
    [
      { name: 'StorageApiError', status: 400 },
      { name: 'StorageApiError', code: 400 },
    ],
    [
      { name: 'StorageUnknownError', statusCode: 599 },
      { name: 'StorageUnknownError', code: 599 },
    ],
    [
      { name: 'PostgresError', code: '23505' },
      { name: 'PostgresError', code: '23505' },
    ],
    [
      { name: 'DrizzleQueryError', code: 'HV00N' },
      { name: 'DrizzleQueryError', code: 'HV00N' },
    ],
    [null, { name: 'other' }],
    ['Error', { name: 'other' }],
  ])('retains exact supported classifications %#', (error, classification) => {
    expect(safeErrorClass(error)).toEqual(classification);
  });

  it('does not execute a getter or inspect a nested cause', () => {
    const read = vi.fn(() => {
      throw new Error('private provider text');
    });
    const error = Object.defineProperties(
      new TypeError('request failed', {
        cause: { name: 'PostgresError', code: '23505', message: 'private query' },
      }),
      {
        name: { get: read },
        code: { get: read },
      }
    );

    expect(safeErrorClass(error)).toEqual({ name: 'other' });
    expect(read).not.toHaveBeenCalled();
    expect(safeErrorClass(new Error('outer', { cause: error }))).toEqual({ name: 'Error' });
  });
});
