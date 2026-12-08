// Explicit ECMAScript whitespace plus ASCII control ranges, also used by PostgreSQL.
// PostgreSQL text cannot store NUL or lone surrogates; refuse both before UTF-8 serialization.
const excludedRanges = [
  [1, 32],
  [127, 127],
  [160, 160],
  [5760, 5760],
  [8192, 8202],
  [8232, 8233],
  [8239, 8239],
  [8287, 8287],
  [12288, 12288],
  [65279, 65279],
] as const;
export const referenceExcludedPattern = `[${excludedRanges
  .map(([from, to]) =>
    from === to
      ? String.fromCodePoint(from)
      : `${String.fromCodePoint(from)}-${String.fromCodePoint(to)}`
  )
  .join('')}]`;
const excluded = new RegExp(referenceExcludedPattern, 'u');
// Unicode mode treats a valid surrogate pair as one scalar, so emoji remain accepted.
const loneSurrogate = /[\uD800-\uDFFF]/u;

export function isNormalizedReference(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    Array.from(value).length >= 1 &&
    Array.from(value).length <= 128 &&
    !value.includes('\u0000') &&
    !loneSurrogate.test(value) &&
    !excluded.test(value)
  );
}
