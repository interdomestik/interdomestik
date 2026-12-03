import { describe, expect, it } from 'vitest';

import { evaluatePeriodEligibility } from './predicate';
import type { CompanyEvidence, ImportedEvidence, IndividualEvidence, PeriodBinding } from './types';

const date = '2026-12-03';
const tenantId = 'tenant-a';
const memberId = 'member-a';
const legalEntityId = 'entity-a';
const sourceVersion = 'approved-v1';
const base = { tenantId, memberId, legalEntityId, sourceVersion };

function individual(change: Partial<IndividualEvidence> = {}): PeriodBinding {
  const identity = { ...base, sourceRootId: 'sale-a' };
  return {
    ...identity,
    periodId: 'period-i',
    kind: 'individual',
    startsOn: '2026-12-03',
    endsBefore: '2027-01-01',
    revoked: false,
    sourceAvailable: true,
    evidence: {
      ...identity,
      kind: 'individual',
      saleId: 'sale-a',
      paymentSaleId: 'sale-a',
      amountMinor: '100',
      paymentAmountMinor: '100',
      currency: 'MKD',
      paymentCurrency: 'MKD',
      channel: 'cash',
      verified: true,
      staffReferenceVerified: true,
      recorderId: 'agent-a',
      verifierId: 'staff-a',
      adapterApplied: false,
      paymentReused: false,
      buyerBound: true,
      ...change,
    },
  };
}

function company(change: Partial<CompanyEvidence> = {}): PeriodBinding {
  const identity = { ...base, sourceRootId: 'year-a' };
  return {
    ...individual(),
    ...identity,
    periodId: 'period-c',
    kind: 'company',
    evidence: {
      ...identity,
      kind: 'company',
      contractYearId: 'year-a',
      paymentContractYearId: 'year-a',
      listContractYearId: 'year-a',
      seatContractYearId: 'year-a',
      paymentVerified: true,
      invoiceMatched: true,
      listApproved: true,
      listVerified: true,
      seatInCapacity: true,
      memberBound: true,
      ...change,
    },
  };
}

function imported(change: Partial<ImportedEvidence> = {}): PeriodBinding {
  const identity = { ...base, sourceRootId: 'list-a' };
  return {
    ...individual(),
    ...identity,
    periodId: 'period-p',
    kind: 'imported',
    evidence: {
      ...identity,
      kind: 'imported',
      listApproved: true,
      memberVerified: true,
      evidenceVerified: true,
      importRowId: 'import-row-a',
      proofRowId: 'import-row-a',
      decisionRowId: 'import-row-a',
      decisionApproved: true,
      evidenceRef: 'invoice:cfcae80a-3e1b-43b1-9afd-2013b533516a',
      sourcePaidThrough: '2026-12-31',
      origin: 'prior_paid_individual',
      ...change,
    },
  };
}

describe('synthetic membership period predicate', () => {
  it.each([
    individual(),
    individual({ channel: 'transfer' }),
    individual({ channel: 'card', adapterApplied: true, verifierId: null }),
    company(),
    imported(),
    imported({ origin: 'prior_paid_company' }),
  ])('accepts verified $kind $periodId without disclosing source facts', binding => {
    const { kind, periodId, startsOn, endsBefore } = binding;
    expect(evaluatePeriodEligibility(binding, date)).toMatchObject({
      kind,
      periodId,
      memberId,
      startsOn,
      endsBefore,
    });
    expect(evaluatePeriodEligibility(binding, date)).not.toHaveProperty('evidence');
    expect(evaluatePeriodEligibility(binding, date)).not.toHaveProperty('legalEntityId');
  });

  it.each<Partial<IndividualEvidence>>([
    { verified: false },
    { verifierId: 'agent-a' },
    { verifierId: null },
    { paymentSaleId: 'different-sale' },
    { paymentAmountMinor: '99' },
    { paymentCurrency: 'EUR' },
    { currency: '' },
    { paymentReused: true },
    { buyerBound: false },
    { channel: 'card', adapterApplied: false },
    { channel: 'transfer', verifierId: null },
    { channel: 'transfer', staffReferenceVerified: false },
    { memberId: 'wrong-member' },
    { tenantId: 'wrong-tenant' },
    { legalEntityId: 'wrong-entity' },
    { sourceVersion: 'wrong-version' },
  ])('denies individual evidence %j', change => {
    expect(evaluatePeriodEligibility(individual(change), date)).toBeNull();
  });

  it.each<Partial<CompanyEvidence>>([
    { paymentVerified: false },
    { invoiceMatched: false },
    { paymentContractYearId: 'other-year' },
    { listContractYearId: 'other-year' },
    { seatContractYearId: 'other-year' },
    { listApproved: false },
    { listVerified: false },
    { seatInCapacity: false },
    { memberBound: false },
  ])('denies company evidence %j', change => {
    expect(evaluatePeriodEligibility(company(change), date)).toBeNull();
  });

  it.each<Partial<ImportedEvidence>>([
    { listApproved: false },
    { memberVerified: false },
    { evidenceVerified: false },
    { importRowId: '' },
    { proofRowId: 'other-row' },
    { decisionRowId: 'other-row' },
    { decisionApproved: false },
    { evidenceRef: '' },
    { sourcePaidThrough: '2027-01-01' },
    { sourcePaidThrough: '2026-12-30' },
    { sourceRootId: 'different-list' },
  ])('denies prior-paid evidence %j', change => {
    expect(evaluatePeriodEligibility(imported(change), date)).toBeNull();
  });

  it.each<Partial<PeriodBinding>>([
    { evidence: null },
    { sourceAvailable: false },
    { revoked: true },
    { startsOn: '2026-12-04' },
    { endsBefore: '2026-12-03' },
    { endsBefore: '2026-12-32' },
  ])('denies inactive or invalid coverage %j', change => {
    expect(evaluatePeriodEligibility({ ...individual(), ...change }, date)).toBeNull();
  });
});
