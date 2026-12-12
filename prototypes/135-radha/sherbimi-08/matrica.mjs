// Amounts are in minor units. Rates are in basis points.
export const matrix = Object.freeze([
  Object.freeze({
    version: 'MK-DEMO 1.0',
    approved: true,
    membershipEntity: 'MK-MEMBER',
    recoveryEntity: 'MK-RECOVERY',
    billingEntity: 'MK-RECOVERY',
    agreement: 'MK-DEMO-08',
    effectiveFrom: '2026-12-01',
    effectiveUntil: '2027-01-01',
    discountBps: 1500,
  }),
  Object.freeze({
    version: 'MK-DEMO 1.1',
    approved: false,
    membershipEntity: 'MK-MEMBER',
    recoveryEntity: 'MK-RECOVERY',
    billingEntity: 'MK-RECOVERY',
    agreement: 'MK-DEMO-08',
    effectiveFrom: '2026-12-01',
    effectiveUntil: '2027-01-01',
    discountBps: 2500,
  }),
]);

const ready = Object.freeze({
  eligible: true,
  membershipEntity: 'MK-MEMBER',
  recoveryEntity: 'MK-RECOVERY',
  agreement: 'MK-DEMO-08',
  quotedOn: '2026-12-04',
  gross: 5_000_000,
  baseFee: 500_000,
  taxBps: 1000,
});
export const scenarios = Object.freeze({
  ready,
  eligibility: Object.freeze({ ...ready, eligible: false }),
  entity: Object.freeze({ ...ready, recoveryEntity: 'OTHER-ENTITY' }),
  agreement: Object.freeze({ ...ready, agreement: null }),
  tooEarly: Object.freeze({ ...ready, quotedOn: '2026-11-30' }),
  expired: Object.freeze({ ...ready, quotedOn: '2027-01-01' }),
  base: Object.freeze({ ...ready, baseFee: null }),
  tax: Object.freeze({ ...ready, taxBps: null }),
});

const money = amount => Number.isSafeInteger(amount) && amount > 0 && amount <= 10_000_000_000;
const rate = value => Number.isInteger(value) && value >= 0 && value <= 10_000;
const entityCode = value => typeof value === 'string' && /^[A-Z0-9-]{1,40}$/.test(value);
function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === value;
}

const portion = (amount, bps) => Math.floor((amount * bps + 5000) / 10000);
const blocked = reason => ({ state: 'blocked', reason });

export function quote(input, rules = matrix) {
  if (input?.eligible !== true) return blocked('eligibility');
  if (!input.agreement) return blocked('agreement');
  if (!money(input.baseFee) || !money(input.gross) || input.baseFee > input.gross) return blocked('base');
  if (!rate(input.taxBps)) return blocked('tax');
  if (!date(input.quotedOn)) return blocked('period');

  if (!Array.isArray(rules)) return blocked('matrix');
  const entityRules = rules.filter(rule => rule?.membershipEntity === input.membershipEntity &&
    rule.recoveryEntity === input.recoveryEntity);
  if (!entityRules.length) return blocked('entity');
  const agreementRules = entityRules.filter(rule => rule.agreement === input.agreement);
  if (!agreementRules.length) return blocked('agreement');
  const datedRules = agreementRules.filter(rule => date(rule.effectiveFrom) && date(rule.effectiveUntil) &&
    rule.effectiveFrom <= input.quotedOn && input.quotedOn < rule.effectiveUntil);
  if (!datedRules.length) return blocked('period');
  const applicable = datedRules.filter(rule => rule.approved === true);
  if (applicable.length !== 1) return blocked('matrix');
  const rule = applicable[0];
  if (!rate(rule.discountBps) || typeof rule.version !== 'string' || !rule.version.trim()) return blocked('matrix');
  if (![rule.membershipEntity,rule.recoveryEntity,rule.billingEntity].every(entityCode)) return blocked('entity');

  const discount = portion(input.baseFee,rule.discountBps);
  const effective = input.baseFee - discount;
  const tax = portion(effective,input.taxBps);
  const standardTotal = input.baseFee + portion(input.baseFee,input.taxBps);
  if (standardTotal > input.gross) return blocked('base');

  const amount = effective + tax;
  const key = JSON.stringify([rule.version,rule.membershipEntity,rule.recoveryEntity,rule.billingEntity,input.agreement,
    input.quotedOn,input.gross,input.baseFee,input.taxBps,rule.discountBps]);
  return {
    state:'quote', key, version:rule.version, agreement:input.agreement, date:input.quotedOn,
    membershipEntity:rule.membershipEntity, recoveryEntity:rule.recoveryEntity, billingEntity:rule.billingEntity,
    gross:input.gross, base:input.baseFee, discount, discountBps:rule.discountBps, effective,
    tax, taxBps:input.taxBps, amount, standardTotal, net:input.gross - amount, savings:standardTotal - amount,
  };
}

export function applyDiscount(input, acceptance, rules = matrix) {
  const calculated = quote(input,rules);
  return calculated.state === 'quote' && acceptance?.signed === true && acceptance.quoteKey === calculated.key
    ? { ...calculated, state:'applied' }
    : null;
}
