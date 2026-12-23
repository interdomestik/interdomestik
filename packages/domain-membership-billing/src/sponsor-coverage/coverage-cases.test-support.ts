import {
  type CoverageEntry,
  type CoverageInputs,
  type CoveragePeriod,
  type EffectiveMembership,
  evaluateCoverage,
} from './evaluate';
import type { SubscriptionRow } from './resolve';

/**
 * The one case table of effective membership. Every reader that turns a coverage source into access
 * runs these cases, so a source cannot mean one thing on a page and another in a claim write.
 */
export type CoverageCase = {
  name: string;
  now: Date;
  inputs: CoverageInputs<SubscriptionRow>;
  source: 'sponsor' | 'subscription' | 'period' | 'none';
  access: boolean;
};

const NOW = new Date('2027-06-01T10:00:00Z');

export const caseSubscription = {
  id: 'sub-1',
  tenantId: 'tenant-1',
  userId: 'member-1',
  provider: 'manual',
  status: 'active',
  planId: 'standard',
  planKey: 'standard-key',
  agentId: 'agent-1',
  branchId: 'branch-1',
  cancelAtPeriodEnd: false,
  currentPeriodStart: new Date('2027-01-01T00:00:00Z'),
  currentPeriodEnd: new Date('2028-01-01T00:00:00Z'),
  gracePeriodEndsAt: null,
} as SubscriptionRow;

const expired: SubscriptionRow = {
  ...caseSubscription,
  currentPeriodEnd: new Date('2027-05-01T00:00:00Z'),
};

export const caseEntry: CoverageEntry = {
  id: 'entry-1',
  sponsorId: 'sponsor-1',
  termId: 'term-1',
  termStart: new Date('2027-01-01T00:00:00Z'),
  termEnd: new Date('2028-01-01T00:00:00Z'),
  terminatedEffectiveAt: null,
  termEffective: true,
  planId: 'family',
  planKey: 'family-key',
  legalEntityId: 'entity-1',
  conflictDecision: 'accepted',
  revokedAt: null,
  outcome: 'seated',
  startsAt: new Date('2027-01-01T00:00:00Z'),
  handoverPaidUntil: null,
};

export const casePeriod: CoveragePeriod = {
  id: 'period-1',
  legalEntityId: 'entity-1',
  legalEntityActive: true,
  firstDay: '2027-03-01',
  lastDay: '2028-02-29',
  activatedAt: new Date('2027-03-02T08:00:00Z'),
  endedAt: null,
};

const none = { subscription: null, entries: [] };
const withPeriod = (change: Partial<CoveragePeriod> = {}) => ({
  ...none,
  periods: [{ ...casePeriod, ...change }],
});

export const coverageCases: readonly CoverageCase[] = [
  { name: 'no source', now: NOW, inputs: none, source: 'none', access: false },
  {
    name: 'an active subscription',
    now: NOW,
    inputs: { ...none, subscription: caseSubscription },
    source: 'subscription',
    access: true,
  },
  {
    name: 'a subscription after its end',
    now: NOW,
    inputs: { ...none, subscription: expired },
    source: 'subscription',
    access: false,
  },
  {
    name: 'a company roster entry',
    now: NOW,
    inputs: { ...none, entries: [caseEntry] },
    source: 'sponsor',
    access: true,
  },
  {
    name: 'a roster entry beside an ended subscription',
    now: NOW,
    inputs: { subscription: expired, entries: [caseEntry] },
    source: 'sponsor',
    access: true,
  },
  {
    name: 'an activated period',
    now: NOW,
    inputs: withPeriod(),
    source: 'period',
    access: true,
  },
  {
    name: 'a period in the first minute of its first Skopje day',
    now: new Date('2027-02-28T23:00:00Z'),
    inputs: withPeriod(),
    source: 'period',
    access: true,
  },
  {
    name: 'a period one moment before its first Skopje day',
    now: new Date('2027-02-28T22:59:59.999Z'),
    inputs: withPeriod(),
    source: 'none',
    access: false,
  },
  {
    name: 'a period in the last moment of its last Skopje day',
    now: new Date('2028-02-29T22:59:59.999Z'),
    inputs: withPeriod(),
    source: 'period',
    access: true,
  },
  {
    name: 'a period once its last Skopje day is over',
    now: new Date('2028-02-29T23:00:00Z'),
    inputs: withPeriod(),
    source: 'none',
    access: false,
  },
  {
    name: 'a period of an inactive legal entity',
    now: NOW,
    inputs: withPeriod({ legalEntityActive: false }),
    source: 'none',
    access: false,
  },
  {
    name: 'a period that was never activated',
    now: NOW,
    inputs: withPeriod({ activatedAt: null }),
    source: 'none',
    access: false,
  },
  {
    name: 'an ended period',
    now: NOW,
    inputs: withPeriod({ endedAt: new Date('2027-05-01T00:00:00Z') }),
    source: 'none',
    access: false,
  },
  {
    name: 'a period with an unreadable day',
    now: NOW,
    inputs: withPeriod({ lastDay: '2028-02-31' }),
    source: 'none',
    access: false,
  },
  {
    name: 'a roster entry beside a period',
    now: NOW,
    inputs: { ...withPeriod(), entries: [caseEntry] },
    source: 'sponsor',
    access: true,
  },
  {
    name: 'a subscription that grants access beside a period',
    now: NOW,
    inputs: { ...withPeriod(), subscription: caseSubscription },
    source: 'subscription',
    access: true,
  },
  {
    name: 'an ended subscription beside a period',
    now: NOW,
    inputs: { ...withPeriod(), subscription: expired },
    source: 'period',
    access: true,
  },
  {
    name: 'an ended subscription beside a period of an inactive entity',
    now: NOW,
    inputs: { ...withPeriod({ legalEntityActive: false }), subscription: expired },
    source: 'subscription',
    access: false,
  },
];

/** What the real evaluator answers for a case; readers under test get exactly this. */
export function caseMembership({
  inputs,
  now,
}: CoverageCase): EffectiveMembership<SubscriptionRow> {
  return evaluateCoverage(inputs, now);
}
