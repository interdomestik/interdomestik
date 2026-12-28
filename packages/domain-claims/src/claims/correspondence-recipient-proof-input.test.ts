import { expect, it } from 'vitest';
import { hiddenProofText, visibleProofText } from './correspondence-recipient-proof-input';

it('matches both original expressions for every Unicode code point', () => {
  const originalVisible = new RegExp(
    '[^\\u0001-\\u0020\\u007F-\\u00A0\\u00AD\\u034F\\u061C\\u115F\\u1160\\u1680\\u17B4\\u17B5\\u180B-\\u180F\\u2000-\\u200F\\u2028-\\u202F\\u205F-\\u206F\\u2800\\u3000\\u3164\\uFE00-\\uFE0F\\uFEFF\\uFFA0\\uFFF0-\\uFFFB\\u{13430}-\\u{1343F}\\u{1BCA0}-\\u{1BCA3}\\u{1D173}-\\u{1D17A}\\u{E0000}-\\u{E0FFF}]',
    'u'
  );
  const originalHidden = new RegExp(
    '[\\u0001-\\u001F\\u007F-\\u009F\\u00AD\\u034F\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u180B-\\u180F\\u200B-\\u200F\\u2028-\\u202E\\u2060-\\u206F\\u2800\\u3164\\uFE00-\\uFE0F\\uFEFF\\uFFA0\\uFFF0-\\uFFFB\\u{13430}-\\u{1343F}\\u{1BCA0}-\\u{1BCA3}\\u{1D173}-\\u{1D17A}\\u{E0000}-\\u{E0FFF}]',
    'u'
  );

  for (let point = 0; point <= 0x10ffff; point++) {
    const character = String.fromCodePoint(point);
    const visible = visibleProofText.test(character);
    const hidden = hiddenProofText.test(character);
    if (visible !== originalVisible.test(character) || hidden !== originalHidden.test(character)) {
      throw new Error(`Text rules changed at U+${point.toString(16).toUpperCase()}`);
    }
  }

  for (const text of ['\u00ad\u034f', '\u3164\ufe00', 'A\u034f', '\ufe00A', 'A\u2000B']) {
    expect(visibleProofText.test(text)).toBe(originalVisible.test(text));
    expect(hiddenProofText.test(text)).toBe(originalHidden.test(text));
  }
});
