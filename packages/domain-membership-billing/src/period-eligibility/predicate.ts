import type { EligiblePeriod, IndividualEvidence, PeriodBinding, PeriodEvidence } from './types';

const identityKeys = [
  'tenantId',
  'memberId',
  'legalEntityId',
  'sourceRootId',
  'sourceVersion',
] as const;
const identifier = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 255 && value.trim() === value;

export function isCivilDate(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/u.test(value) ||
    value.startsWith('0000')
  ) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** The one rule for "a payment of the sale's amount": both sides stored, same currency, same minor units. */
export function paysSaleAmount(
  amounts: Pick<
    IndividualEvidence,
    'amountMinor' | 'paymentAmountMinor' | 'currency' | 'paymentCurrency'
  >
): boolean {
  return (
    typeof amounts.amountMinor === 'string' &&
    /^[1-9]\d{0,29}$/u.test(amounts.amountMinor) &&
    amounts.amountMinor === amounts.paymentAmountMinor &&
    typeof amounts.currency === 'string' &&
    /^[A-Z]{3}$/u.test(amounts.currency) &&
    amounts.currency === amounts.paymentCurrency
  );
}

function individualVerified(evidence: Extract<PeriodEvidence, { kind: 'individual' }>) {
  if (
    evidence.verified !== true ||
    evidence.paymentReused !== false ||
    evidence.buyerBound !== true ||
    !identifier(evidence.saleId) ||
    evidence.saleId !== evidence.paymentSaleId ||
    !paysSaleAmount(evidence)
  )
    return false;
  if (evidence.channel === 'card') return evidence.adapterApplied === true;
  if (!identifier(evidence.verifierId)) return false;
  if (evidence.channel === 'cash') {
    return identifier(evidence.recorderId) && evidence.recorderId !== evidence.verifierId;
  }
  return evidence.channel === 'transfer' && evidence.staffReferenceVerified === true;
}

function sourceVerified(evidence: PeriodEvidence, endsBefore: string) {
  switch (evidence.kind) {
    case 'individual':
      return individualVerified(evidence);
    case 'company':
      return (
        identifier(evidence.contractYearId) &&
        evidence.contractYearId === evidence.paymentContractYearId &&
        evidence.contractYearId === evidence.listContractYearId &&
        evidence.contractYearId === evidence.seatContractYearId &&
        evidence.paymentVerified === true &&
        evidence.invoiceMatched === true &&
        evidence.listApproved === true &&
        evidence.listVerified === true &&
        evidence.seatInCapacity === true &&
        evidence.memberBound === true
      );
    case 'imported': {
      if (!isCivilDate(evidence.sourcePaidThrough)) return false;
      const end = new Date(`${endsBefore}T00:00:00Z`);
      end.setUTCDate(end.getUTCDate() - 1);
      return (
        identifier(evidence.importRowId) &&
        evidence.importRowId === evidence.proofRowId &&
        evidence.importRowId === evidence.decisionRowId &&
        evidence.decisionApproved === true &&
        evidence.listApproved === true &&
        evidence.memberVerified === true &&
        evidence.evidenceVerified === true &&
        identifier(evidence.evidenceRef) &&
        (evidence.origin === 'prior_paid_individual' || evidence.origin === 'prior_paid_company') &&
        evidence.sourcePaidThrough === end.toISOString().slice(0, 10)
      );
    }
    default:
      return false;
  }
}

/** Evaluates synthetic source facts. No live evidence adapter is registered by A0. */
export function evaluatePeriodEligibility(
  binding: PeriodBinding,
  asOfDay: string
): EligiblePeriod | null {
  if (
    binding?.sourceAvailable !== true ||
    binding.revoked !== false ||
    !binding.evidence ||
    !isCivilDate(asOfDay) ||
    !isCivilDate(binding.startsOn) ||
    !isCivilDate(binding.endsBefore) ||
    binding.startsOn >= binding.endsBefore ||
    binding.startsOn > asOfDay ||
    asOfDay >= binding.endsBefore ||
    !identifier(binding.periodId) ||
    binding.kind !== binding.evidence.kind ||
    !identityKeys.every(
      key => identifier(binding[key]) && binding[key] === binding.evidence?.[key]
    ) ||
    !sourceVerified(binding.evidence, binding.endsBefore)
  )
    return null;
  return Object.freeze({
    periodId: binding.periodId,
    memberId: binding.memberId,
    kind: binding.kind,
    startsOn: binding.startsOn,
    endsBefore: binding.endsBefore,
  });
}
