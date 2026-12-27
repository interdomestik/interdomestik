import { DrizzleQueryError } from 'drizzle-orm/errors';
import { describe, expect, it } from 'vitest';
import { failureDiagnostics } from './failure-diagnostics';

const text = 'member@example.test /private/file.pdf token=x';
const failure = (fields: Record<string, unknown> = {}) => Object.assign(new Error(text), fields);

describe('failureDiagnostics', () => {
  it.each([
    [failure({ name: 'PostgresError', code: '42P01' }), { name: 'PostgresError', code: '42P01' }],
    [
      new DrizzleQueryError(text, [text], failure({ name: 'PostgresError', code: '23505' })),
      { name: 'PostgresError', code: '23505' },
    ],
    [
      failure({ name: 'StorageApiError', status: 409, statusCode: 'Duplicate' }),
      { name: 'StorageApiError', status: 409 },
    ],
    [failure({ statusCode: '409' }), { name: 'Error', status: 409 }],
    [
      new TypeError(text, { cause: { code: 'ENOTFOUND' } }),
      { name: 'TypeError', code: 'ENOTFOUND' },
    ],
  ])('keeps the labels that lead to the fault', (error, labels) => {
    expect(failureDiagnostics(error)).toEqual({ kind: 'unknown', ...labels });
  });

  it.each([
    ['free text in every field', failure({ name: text, code: text, status: text })],
    ['values shaped like labels', failure({ name: 'TokenSecret', code: 'FAKE_TOKEN_FIXTURE' })],
    ['a status that is no HTTP error', failure({ code: '99ABC', status: 123456 })],
    ['a string', text],
    ['nothing', undefined],
  ])('answers the neutral labels for %s', (_name, error) => {
    expect(failureDiagnostics(error)).toEqual({ kind: 'unknown', name: 'Error' });
  });

  it('survives an error that refuses to be read and a cause that points at itself', () => {
    const closed = Object.defineProperty(new Error(text), 'code', {
      get: () => {
        throw new Error(text);
      },
    });
    expect(failureDiagnostics(closed)).toEqual({ kind: 'unknown', name: 'UnknownError' });
    const loop = failure();
    loop.cause = loop;
    expect(failureDiagnostics(loop)).toEqual({ kind: 'unknown', name: 'Error' });
  });
});
