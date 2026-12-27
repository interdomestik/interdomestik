import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { permits } from './member-import-rules';

const SOURCE = path.resolve(__dirname, '../..');

// Rule (b) holds because one module alone decides when a write stops being owed its outcome.
it('lets only the rules write the owed write of a state', () => {
  const writers = readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
    .filter(file => /\.tsx?$/.test(file) && !/\.test(-support)?\.tsx?$/.test(file))
    .filter(file =>
      /\bowed\s*:(?!\s*(Owed|unknown)\b)/.test(readFileSync(path.join(SOURCE, file), 'utf8'))
    );
  expect(writers).toEqual(['components/membership/member-import-rules.ts']);
});

it('lets the person only check, renew, repeat or leave while a write is owed its outcome', () => {
  const owing = { owed: {} };
  for (const type of [
    'open',
    'choose',
    'confirm',
    'check',
    'chooseFile',
    'chooseEntity',
    'correct',
  ]) {
    expect(permits(owing, { type })).toBe(false);
    expect(permits({ owed: null }, { type })).toBe(true);
  }
  for (const type of ['outcome', 'renew', 'reconfirm', 'submit', 'leave', 'resume', 'answered']) {
    expect(permits(owing, { type })).toBe(true);
  }
});
