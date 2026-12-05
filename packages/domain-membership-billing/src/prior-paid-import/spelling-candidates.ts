import type { PriorPaidImportRow } from './fields';

export type SpellingIdentity = Pick<PriorPaidImportRow, 'email' | 'firstName' | 'lastName'>;

export function priorPaidSpellingBucket(row: SpellingIdentity) {
  const separator = row.email.lastIndexOf('@');
  const local = row.email.slice(0, separator);
  const domain = row.email.slice(separator + 1);
  const key = JSON.stringify([
    row.firstName.normalize('NFC'),
    row.lastName.normalize('NFC'),
    domain,
  ]);
  return { key, local };
}

export function oneEditApart(first: string, second: string): boolean {
  if (first === second || Math.abs(first.length - second.length) > 1) return false;
  let offset = 0;
  while (offset < Math.min(first.length, second.length) && first[offset] === second[offset]) {
    offset++;
  }
  if (first.length !== second.length) {
    const [shorter, longer] = first.length < second.length ? [first, second] : [second, first];
    return shorter.slice(offset) === longer.slice(offset + 1);
  }
  if (first.slice(offset + 1) === second.slice(offset + 1)) return true;
  return (
    first[offset] === second[offset + 1] &&
    first[offset + 1] === second[offset] &&
    first.slice(offset + 2) === second.slice(offset + 2)
  );
}

/** Potential spelling candidates within this parsed file only; never an identity match. */
export function priorPaidSpellingCandidateLines(
  rows: readonly (SpellingIdentity & { line: number })[]
): number[] {
  const groups = new Map<string, { local: string; line: number }[]>();
  const lines = new Set<number>();
  for (const row of rows) {
    const { key, local } = priorPaidSpellingBucket(row);
    const group = groups.get(key) ?? [];
    for (const previous of group) {
      if (oneEditApart(previous.local, local)) {
        lines.add(previous.line);
        lines.add(row.line);
      }
    }
    group.push({ local, line: row.line });
    groups.set(key, group);
  }
  return [...lines].sort((first, second) => first - second);
}
