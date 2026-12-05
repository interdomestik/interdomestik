import {
  type ComparisonEvidence,
  type CurrentRow,
  hasKey,
  type IdentityReservation,
  matchObservation,
  MAX_PEER_FACTS,
  overCapacityLines,
  type ParsedRowIdentity,
  type PreparedComparison,
} from './cross-source-evidence';
import { MAX_DATA_RECORDS } from './csv';
import { assessPriorPaidReplay, type PriorPaidReplayLookup } from './replay-assessment';
import {
  oneEditApart,
  priorPaidSpellingBucket,
  priorPaidSpellingCandidateLines,
} from './spelling-candidates';

export type { ComparisonEvidence, CurrentRow } from './cross-source-evidence';

type RefusalCode = 'IDENTITY_ALREADY_RESERVED' | 'COMPANY_CAPACITY_EXCEEDED' | 'SPELLING_REVIEW';
type Finding<Code extends string> = Readonly<{ line: number; code: Code }>;
type Preview =
  | Readonly<{ kind: 'clear' }>
  | Readonly<{ kind: 'replay'; writes: readonly [] }>
  | Readonly<{ kind: 'review'; findings: readonly Finding<'SPELLING_REVIEW'>[] }>
  | Readonly<{ kind: 'refused'; findings: readonly Finding<RefusalCode>[] }>
  | Readonly<{ kind: 'refused'; code: 'EVIDENCE_UNAVAILABLE' | 'REPLAY_CONFLICT' }>;

const unavailable = { kind: 'refused', code: 'EVIDENCE_UNAVAILABLE' } as const;
const MAX_SPELLING_COMPARISONS = 100_000;
const MAX_PHYSICAL_LINE = MAX_DATA_RECORDS + 1;

function validIdentity(identity: IdentityReservation): boolean {
  return hasKey(identity.mailboxKey) && (identity.memberKey === null || hasKey(identity.memberKey));
}

function validRows(rows: readonly CurrentRow[], parsedRows: readonly ParsedRowIdentity[]): boolean {
  if (rows.length === 0 || rows.length > MAX_DATA_RECORDS || rows.length !== parsedRows.length) {
    return false;
  }
  const byLine = new Map(parsedRows.map(row => [row.line, row]));
  const lines = new Set(rows.map(row => row.line));
  return (
    lines.size === rows.length &&
    byLine.size === rows.length &&
    rows.every(row => {
      const parsed = byLine.get(row.line);
      return (
        parsed !== undefined &&
        Number.isSafeInteger(row.line) &&
        row.line >= 2 &&
        row.line <= MAX_PHYSICAL_LINE &&
        row.spelling.email === parsed.email &&
        row.spelling.firstName === parsed.firstName &&
        row.spelling.lastName === parsed.lastName &&
        validIdentity(row) &&
        (row.companyYear === null || hasKey(row.companyYear))
      );
    })
  );
}

function countKeys<T>(values: readonly T[], key: (value: T) => string | null) {
  const counts = new Map<string, number>();
  for (const value of values) {
    const id = key(value);
    if (id !== null) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

function collidingLines(rows: readonly CurrentRow[], peers: readonly IdentityReservation[]) {
  const population = [...rows, ...peers];
  const mailboxes = countKeys(population, entry => entry.mailboxKey);
  const members = countKeys(population, entry => entry.memberKey);
  return rows
    .filter(
      row =>
        (mailboxes.get(row.mailboxKey) ?? 0) > 1 ||
        (row.memberKey !== null && (members.get(row.memberKey) ?? 0) > 1)
    )
    .map(row => row.line);
}

function spellingLines(rows: readonly CurrentRow[], peers: readonly IdentityReservation[]) {
  const groups = new Map<string, string[]>();
  for (const peer of peers) {
    if (!peer.spelling) continue;
    const { key, local } = priorPaidSpellingBucket(peer.spelling);
    const aliases = groups.get(key) ?? [];
    aliases.push(local);
    groups.set(key, aliases);
  }

  const current = rows.map(row => ({ ...row.spelling, line: row.line }));
  const buckets = current.map(priorPaidSpellingBucket);
  const currentCounts = countKeys(buckets, bucket => bucket.key);
  let comparisons = 0;
  for (const [key, count] of currentCounts) {
    comparisons += count * (groups.get(key)?.length ?? 0);
    if (comparisons > MAX_SPELLING_COMPARISONS) return null;
  }

  const lines = new Set(priorPaidSpellingCandidateLines(current));
  for (const [index, { key, local }] of buckets.entries()) {
    if (groups.get(key)?.some(peer => oneEditApart(local, peer))) lines.add(current[index].line);
  }
  return [...lines].sort((left, right) => left - right);
}

function findings<Code extends string>(lines: readonly number[], code: Code): Finding<Code>[] {
  return lines.map(line => ({ line, code }));
}

/** Compare in-memory facts collected from one trusted observation. The result carries no authority. */
export function classifyCrossSourcePreview(
  prepared: PreparedComparison,
  replay: Readonly<{ lookup: PriorPaidReplayLookup; observation: string }>,
  comparison: ComparisonEvidence
): Preview {
  const { rows } = prepared;
  if (
    !validRows(rows, prepared.parsedRows) ||
    !matchObservation(prepared, comparison, replay.observation)
  ) {
    return unavailable;
  }

  const replayDecision = assessPriorPaidReplay(prepared.replay, replay.lookup);
  if (replayDecision === 'replay') return { kind: 'replay', writes: [] };
  if (replayDecision === 'conflict') return { kind: 'refused', code: 'REPLAY_CONFLICT' };

  const peerCount = comparison.sources.reduce((n, source) => n + source.reservations.length, 0);
  if (peerCount > MAX_PEER_FACTS) return unavailable;
  const peers = comparison.sources.flatMap(source => source.reservations);
  if (!peers.every(validIdentity)) return unavailable;

  const overCapacity = overCapacityLines(rows, comparison.capacity);
  const spelling = spellingLines(rows, peers);
  if (!overCapacity || !spelling) return unavailable;

  const collisions = new Set(collidingLines(rows, peers));
  if (overCapacity.length > 0 || collisions.size > 0) {
    const refusalFindings = [
      ...findings(overCapacity, 'COMPANY_CAPACITY_EXCEEDED'),
      ...findings([...collisions], 'IDENTITY_ALREADY_RESERVED'),
      ...findings(
        spelling.filter(line => !collisions.has(line)),
        'SPELLING_REVIEW'
      ),
    ].sort((left, right) => left.line - right.line || left.code.localeCompare(right.code, 'en'));
    return { kind: 'refused', findings: refusalFindings };
  }
  if (spelling.length > 0)
    return { kind: 'review', findings: findings(spelling, 'SPELLING_REVIEW') };
  return { kind: 'clear' };
}
