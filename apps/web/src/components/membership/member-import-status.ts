// The one place a list's current status lives. The result card and the history both read it.

export const IMPORT_STATUSES = ['pending', 'approved', 'rejected', 'revoked'] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];
export type Statuses = ReadonlyMap<string, string>;

const RANK: ReadonlyMap<string, number> = new Map([
  ['pending', 0],
  ['approved', 1],
  ['rejected', 1],
  ['revoked', 2],
]);
const rank = (status: string | undefined) => RANK.get(status ?? '') ?? -1;

/**
 * Decisions are terminal and a revocation follows an approval, so a status only moves forward and a
 * late older answer changes nothing. Of two contradicting decisions the fresh history read wins.
 */
export function mergeStatuses(
  known: Statuses,
  answered: readonly Readonly<{ listId: string; current: string }>[],
  source: 'history' | 'answer'
): Statuses {
  const next = new Map(known);
  for (const { listId, current } of answered) {
    const step = rank(current) - rank(next.get(listId));
    if (!next.has(listId) || step > 0 || (step === 0 && source === 'history')) {
      next.set(listId, current);
    }
  }
  return next;
}
