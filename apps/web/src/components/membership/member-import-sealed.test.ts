import { disarmAccountTabUnloadWarning } from '@/lib/account-tab-browser';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { hold, openSealed, recall, seal } from './member-import-sealed';

const SOURCE = path.resolve(__dirname, '../..');

it('shows nothing of a sealed request, also not in a copy of the state', () => {
  const sealed = seal({ reason: 'duplicate' });
  expect(JSON.stringify({ ...sealed })).toBe('{}');
  expect(Object.values(sealed)).toEqual([]);
  expect(openSealed(sealed)).toEqual({ reason: 'duplicate' });
});

it('is opened by the two request modules only', () => {
  const opened = readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
    .filter(file => /\.tsx?$/.test(file) && !/\.test(-support)?\.tsx?$/.test(file))
    .filter(file => readFileSync(path.join(SOURCE, file), 'utf8').includes('openSealed'));
  opened.sort((one, other) => one.localeCompare(other));
  expect(opened).toEqual([
    'components/membership/member-import-sealed.ts',
    'features/admin/member-import/review/review-requests.ts',
    'features/staff/member-import/staff-import-requests.ts',
  ]);
});

describe('the memory of the tab', () => {
  const held = (viewer: string) => ({ viewer, sent: seal({ key: viewer }), about: null });
  afterEach(() => hold('staff', 'nobody', null));

  it('gives a record back to the same kind of screen only', () => {
    const record = held('A');
    hold('staff', 'A', record);
    expect(recall('staff')).toBe(record);
    expect(recall('review')).toBeNull();
    expect(JSON.stringify(recall('staff'))).toBe('{"viewer":"A","sent":{},"about":null}');
  });

  it('is cleared by its own screen, and by another viewer on any screen', () => {
    hold('staff', 'A', held('A'));
    // The other screen does not know its viewer yet, or it is the same one.
    hold('review', null, null);
    hold('review', 'A', null);
    expect(recall('staff')).not.toBeNull();
    hold('review', 'B', null);
    expect(recall('staff')).toBeNull();
    hold('staff', 'A', held('A'));
    hold('staff', null, null);
    expect(recall('staff')).toBeNull();
  });

  it.each(['staff', 'review'] as const)(
    'disarms the %s warning, even after another hold',
    screen => {
      const warns = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
      const record = held('A');
      try {
        hold(screen, 'A', record);
        expect(warns()).toBe(true);
        disarmAccountTabUnloadWarning();
        expect(warns()).toBe(false);
        hold(screen, 'A', record);
        expect(warns()).toBe(false);
      } finally {
        hold(screen, 'A', null);
        delete document.documentElement.dataset.accountTabLeaving;
      }
    }
  );
});
