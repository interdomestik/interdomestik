import { describe, expect, it } from 'vitest';

import {
  actionFailure,
  defaultFailureMessage,
  markTargetRefused,
  openAnswer,
  toActionError,
} from './safe-action.failure';

describe('failure messages', () => {
  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'a code named like an Object.prototype member gets the plain fallback: %s (r3 B17)',
    code => {
      expect(defaultFailureMessage(code)).toBe('Request failed');
      const error = toActionError(actionFailure(code));
      expect(error.error).toBe('Request failed');
      expect(JSON.parse(JSON.stringify(error))).toEqual({
        success: false,
        error: 'Request failed',
        code,
      });
    }
  );

  it('a known code keeps its fixed message', () => {
    expect(toActionError(actionFailure('FORBIDDEN')).error).toBe('Forbidden');
  });
});

it('carries the target beside an answer that stays as it is', () => {
  const shared = Object.freeze(actionFailure('VALIDATION_ERROR', 'Denied'));
  const first = markTargetRefused(shared, { type: 'claim', id: 'c-1' });
  const second = markTargetRefused(shared, { type: 'claim', id: 'c-2' });
  const markOf = (id: string) => ({ answer: shared, mark: { type: 'claim', id } });
  expect(openAnswer(first)).toEqual(markOf('c-1'));
  expect(openAnswer(second)).toEqual(markOf('c-2'));
  expect(openAnswer(first).answer).toBe(shared);
  expect(openAnswer(markTargetRefused(first)).answer).toBe(shared);
  expect(openAnswer(shared)).toEqual({ answer: shared });
  expect(JSON.stringify(first)).toBe('{}');
});
