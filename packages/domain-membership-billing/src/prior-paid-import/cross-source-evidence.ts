import { MAX_DATA_RECORDS } from './csv';
import type { PreparedPriorPaidReplay } from './replay-assessment';
import type { SpellingIdentity } from './spelling-candidates';

export const MAX_PEER_FACTS = 10_000;
const MAX_COMPANY_SEATS = 500;

export type IdentityReservation = Readonly<{
  mailboxKey: string;
  memberKey: string | null;
  spelling: SpellingIdentity | null;
}>;
export type CurrentRow = Readonly<
  IdentityReservation & { line: number; companyYear: string | null; spelling: SpellingIdentity }
>;

type Capacity = Readonly<{
  companyYear: string;
  approved: number;
  usedSeatKeys: readonly string[];
}>;

export type ParsedRowIdentity = Readonly<SpellingIdentity & { line: number }>;
type SourcePopulation = Readonly<{ key: string; reservationCount: number }>;

type Observation = Readonly<{ replay: PreparedPriorPaidReplay; observation: string }>;
export type PreparedComparison = Readonly<
  Observation & {
    sourcePopulation: readonly SourcePopulation[];
    parsedRows: readonly ParsedRowIdentity[];
    rows: readonly CurrentRow[];
  }
>;
export type ComparisonEvidence = Readonly<
  Observation & {
    sources: readonly Readonly<{ key: string; reservations: readonly IdentityReservation[] }>[];
    capacity: readonly Capacity[];
  }
>;

export const hasKey = (key: string) => typeof key === 'string' && key.trim().length > 0;

export function matchObservation(
  expected: PreparedComparison,
  observed: ComparisonEvidence,
  replayObservation: string
): boolean {
  const { replay: left, observation, sourcePopulation } = expected;
  const { replay: right, sources } = observed;
  const covered = new Map(sources.map(source => [source.key, source.reservations.length]));
  return (
    hasKey(observation) &&
    observation === observed.observation &&
    observation === replayObservation &&
    hasKey(left.binding.uploadKey) &&
    hasKey(left.binding.scopeWitness) &&
    hasKey(left.exactFileMac) &&
    left.binding.uploadKey === right.binding.uploadKey &&
    left.binding.scopeWitness === right.binding.scopeWitness &&
    left.exactFileMac === right.exactFileMac &&
    left.orderedListMacs.length > 0 &&
    left.orderedListMacs.length <= MAX_DATA_RECORDS &&
    new Set(left.orderedListMacs).size === left.orderedListMacs.length &&
    left.orderedListMacs.length === right.orderedListMacs.length &&
    left.orderedListMacs.every(
      (mac, index) => hasKey(mac) && mac === right.orderedListMacs[index]
    ) &&
    sourcePopulation.length > 0 &&
    sourcePopulation.length <= MAX_PEER_FACTS &&
    sourcePopulation.length === sources.length &&
    covered.size === sourcePopulation.length &&
    new Set(sourcePopulation.map(source => source.key)).size === covered.size &&
    sourcePopulation.every(
      source => hasKey(source.key) && covered.get(source.key) === source.reservationCount
    )
  );
}

export function overCapacityLines(
  rows: readonly CurrentRow[],
  capacities: readonly Capacity[]
): readonly number[] | null {
  const byYear = new Map<string, number[]>();
  for (const row of rows) {
    if (row.companyYear === null) continue;
    const lines = byYear.get(row.companyYear) ?? [];
    lines.push(row.line);
    byYear.set(row.companyYear, lines);
  }
  if (byYear.size !== capacities.length) return null;

  const refused: number[] = [];
  const seen = new Set<string>();
  let factCount = 0;
  for (const capacity of capacities) {
    const lines = byYear.get(capacity.companyYear);
    factCount += capacity.usedSeatKeys.length;
    if (
      !lines ||
      seen.has(capacity.companyYear) ||
      !Number.isSafeInteger(capacity.approved) ||
      capacity.approved < 1 ||
      factCount > MAX_PEER_FACTS ||
      !capacity.usedSeatKeys.every(hasKey)
    ) {
      return null;
    }
    seen.add(capacity.companyYear);
    const occupied = new Set(capacity.usedSeatKeys).size;
    const limit = Math.min(capacity.approved, MAX_COMPANY_SEATS);
    if (occupied + lines.length > limit) refused.push(...lines);
  }
  return refused;
}
