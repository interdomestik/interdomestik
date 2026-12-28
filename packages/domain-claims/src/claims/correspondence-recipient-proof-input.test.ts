import { expect, it } from 'vitest';
import { z } from 'zod';
import { registerText } from './case-register-input';
import { classifyProofText, recipientProofInput } from './correspondence-recipient-proof-input';

const originalVisible = new RegExp(
  '[^\\u0001-\\u0020\\u007F-\\u00A0\\u00AD\\u034F\\u061C\\u115F\\u1160\\u1680\\u17B4\\u17B5\\u180B-\\u180F\\u2000-\\u200F\\u2028-\\u202F\\u205F-\\u206F\\u2800\\u3000\\u3164\\uFE00-\\uFE0F\\uFEFF\\uFFA0\\uFFF0-\\uFFFB\\u{13430}-\\u{1343F}\\u{1BCA0}-\\u{1BCA3}\\u{1D173}-\\u{1D17A}\\u{E0000}-\\u{E0FFF}]',
  'u'
);
const originalHidden = new RegExp(
  '[\\u0001-\\u001F\\u007F-\\u009F\\u00AD\\u034F\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u180B-\\u180F\\u200B-\\u200F\\u2028-\\u202E\\u2060-\\u206F\\u2800\\u3164\\uFE00-\\uFE0F\\uFEFF\\uFFA0\\uFFF0-\\uFFFB\\u{13430}-\\u{1343F}\\u{1BCA0}-\\u{1BCA3}\\u{1D173}-\\u{1D17A}\\u{E0000}-\\u{E0FFF}]',
  'u'
);

const textSamples = [
  '',
  '\u00ad\u034f',
  '\u3164\ufe00',
  'A\u034f',
  '\ufe00A',
  'A\u2000B',
  '\u0020\u00a0\u1680\u202f\u205f\u3000',
  '\u{13430}\u{e0100}',
  '\u{1f600}\u{e0100}',
  '\ud800',
  '\udfff',
  '\ud800\u{e0100}\udfff',
];

it('matches both original expressions for every Unicode code point', () => {
  const changed: string[] = [];
  for (let point = 0; point <= 0x10ffff; point++) {
    const character = String.fromCodePoint(point);
    const { hasVisible, hasHidden } = classifyProofText(character);
    if (
      hasVisible !== originalVisible.test(character) ||
      hasHidden !== originalHidden.test(character)
    ) {
      changed.push(`U+${point.toString(16).toUpperCase()}`);
    }
  }
  expect(changed).toEqual([]);
});

it('matches both original expressions for whole strings', () => {
  for (const text of textSamples) {
    expect(classifyProofText(text)).toEqual({
      hasVisible: originalVisible.test(text),
      hasHidden: originalHidden.test(text),
    });
  }
});

it('preserves the validation issues from the previous schema', () => {
  const joiner = '\\u034F';
  const selectors = '\\uFE00-\\uFE0F';
  const previousVisible = new RegExp(
    `(?!${joiner}|[${selectors}])${originalVisible.source.replace(joiner, '').replace(selectors, '')}`,
    'u'
  );
  const previousInput = z.strictObject({
    destination: registerText(500).regex(previousVisible),
    addressSource: recipientProofInput.shape.addressSource,
    sourceReference: registerText(1000)
      .regex(previousVisible)
      .refine(value => !originalHidden.test(value)),
  });

  for (const text of [...textSamples, '\u0000', '\u034f'.repeat(1001), null]) {
    const input = { destination: text, addressSource: 'official_register', sourceReference: text };
    const expected = previousInput.safeParse(input);
    const actual = recipientProofInput.safeParse(input);
    expect(actual.success).toBe(expected.success);
    expect(actual.error?.issues).toEqual(expected.error?.issues);
  }
});
