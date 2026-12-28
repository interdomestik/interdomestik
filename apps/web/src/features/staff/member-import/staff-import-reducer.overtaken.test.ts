import { checking } from './staff-import-reducer.test-support';
import { describe, expect, it } from 'vitest';
import { reduce } from './staff-import-reducer';
import {
  again,
  answered,
  asked,
  attemptOf,
  chosen,
  eligible,
  fileOf,
  listed,
  lost,
  recorded,
  sheet,
  unknown,
} from './staff-import-reducer.test-support';
import { viewOf } from './staff-import-state';

describe('an answer that a newer history has overtaken', () => {
  // Round 5: an answer on its way when a newer history comes brings no content and no permission.
  it('takes no check that answers after a newer history', () => {
    const check = checking(chosen());
    const newer = listed(reduce(check, { type: 'retry' }));
    expect(newer.request).toBe(check.request);
    const overtaken = answered(newer, eligible());
    expect(overtaken.request).toBeNull();
    expect(overtaken.flow).toMatchObject({ at: 'choose', note: 'checkCleared' });
    expect(fileOf(overtaken)).toBe(sheet);
    expect(reduce(overtaken, { type: 'submit', verified: true })).toBe(overtaken);
    // The same for a result: it is not shown from an answer that the history has overtaken.
    expect(viewOf(answered(newer, recorded()))).toBe('choose');
  });

  it('gives no renewal and counts no check that answers after a newer history', () => {
    const renewing = reduce(asked(), { type: 'renew' });
    const newer = listed(reduce(renewing, { type: 'retry' }));
    const overtaken = answered(newer, again());
    expect(viewOf(overtaken)).toBe('open');
    expect(attemptOf(overtaken)).toMatchObject({ shown: null, proof: null, note: 'renewalEnded' });
    const asking = reduce(lost(), { type: 'outcome' });
    const unchecked = answered(listed(reduce(asking, { type: 'retry' })), unknown);
    expect(attemptOf(unchecked).checked).toBe(false);
    // An outcome still ends it, but its card comes only with the history that is read then.
    const found = answered(listed(reduce(asking, { type: 'retry' })), recorded());
    expect(found.owed).toBeNull();
    expect(found.flow).toMatchObject({ at: 'choose', note: 'resultCleared' });
    expect(found.reading).not.toBeNull();
  });
});
