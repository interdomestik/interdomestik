import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { openSealed, seal } from './member-import-sealed';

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
  expect(opened.sort()).toEqual([
    'components/membership/member-import-sealed.ts',
    'features/admin/member-import/review/review-requests.ts',
    'features/staff/member-import/staff-import-requests.ts',
  ]);
});
