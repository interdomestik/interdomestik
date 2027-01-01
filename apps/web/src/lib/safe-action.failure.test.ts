import { describe, expect, it } from 'vitest';

import {
  actionFailure,
  defaultFailureMessage,
  isActionFailure,
  markTargetRefused,
  takeRefusalMark,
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

it('marks an equal copy of a failure and leaves the original alone', () => {
  const shared = Object.freeze(actionFailure('VALIDATION_ERROR', 'Denied'));
  const marked = markTargetRefused(shared, { type: 'claim', id: 'c-1' });
  expect(marked).toEqual(shared);
  expect(isActionFailure(marked) && Object.isFrozen(marked)).toBe(true);
  expect(takeRefusalMark(shared)).toBeUndefined();
  expect(takeRefusalMark(marked)).toEqual({ type: 'claim', id: 'c-1' });
});
