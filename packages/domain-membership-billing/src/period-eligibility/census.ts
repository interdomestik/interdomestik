import { evaluatePeriodEligibility } from './predicate';
import type { PeriodBinding } from './types';

export type ActiveCoverage = Pick<
  PeriodBinding,
  'tenantId' | 'periodId' | 'memberId' | 'legalEntityId'
> & { kind: string | null };

type CensusSource = Readonly<Record<'activeInventory' | PeriodBinding['kind'], boolean>>;

function periodKey({ tenantId, periodId }: Pick<ActiveCoverage, 'tenantId' | 'periodId'>) {
  return JSON.stringify([tenantId, periodId]);
}

export function inspectEligibilityCensus(
  active: readonly ActiveCoverage[],
  bindings: readonly PeriodBinding[],
  asOf: string,
  source: CensusSource
) {
  const exceptions = { individual: 0, company: 0, imported: 0 };
  const sourceNames = ['activeInventory', 'individual', 'company', 'imported'] as const;
  const unavailable = new Set(sourceNames.filter(name => source[name] !== true));
  const byPeriod = new Map<string, PeriodBinding | null>();
  for (const binding of bindings) {
    const key = periodKey(binding);
    byPeriod.set(key, byPeriod.has(key) ? null : binding);
  }

  let unclassified = 0;
  for (const coverage of active) {
    const { kind } = coverage;
    if (kind !== 'individual' && kind !== 'company' && kind !== 'imported') {
      unclassified++;
      continue;
    }
    if (!source[kind]) continue;

    const binding = byPeriod.get(periodKey(coverage));
    if (binding?.sourceAvailable === false) {
      unavailable.add(kind);
      continue;
    }

    if (
      !binding ||
      binding.kind !== kind ||
      binding.memberId !== coverage.memberId ||
      binding.legalEntityId !== coverage.legalEntityId ||
      !evaluatePeriodEligibility(binding, asOf)
    ) {
      exceptions[kind]++;
    }
  }

  return {
    ok:
      unclassified === 0 && unavailable.size === 0 && Object.values(exceptions).every(n => n === 0),
    exceptions,
    unclassified,
    unavailable: [...unavailable],
  };
}
