export const day = 24 * 60 * 60 * 1000;
export const documentClasses = ['vehiclePhotos', 'repairEstimate'];

export const offer = Object.freeze({
  expertId: 'EXPERT-DEMO-07',
  country: 'MK',
  specialty: 'vehicleDamage',
  amount: 4200,
  currency: 'MKD',
  payer: 'member',
  reimbursement: 'none',
  cancellation: 'beforeVisit',
  settlementDeduction: 'none',
});

const passed = Object.freeze({
  eligible: true, identity: true, scope: true, conflictFree: true,
  licensed: true, agreement: true, caseGrant: true, costTerms: true,
});
const blocked = Object.keys(passed).map(key => [key, Object.freeze({ ...passed, [key]: false })]);
export const examples = Object.freeze({ ready: passed, ...Object.fromEntries(blocked) });

export function firstMissing(checks) {
  return Object.keys(passed).find(key => checks?.[key] !== true) ?? null;
}

export function appoint({ member, checks, consent, costApproved, now }) {
  if (!member?.ref || firstMissing(checks) || consent !== true || costApproved !== true ||
      !Number.isFinite(now)) return null;
  return { caseRef: member.ref, expertId: offer.expertId, createdAt: now, expiresAt: now + day, revoked: false };
}

export function canExpertRead(grant, { caseRef, expertId, documentClass } = {}, now) {
  return Boolean(grant && grant.revoked === false && Number.isFinite(now) &&
    grant.createdAt <= now && now < grant.expiresAt && caseRef === grant.caseRef &&
    expertId === grant.expertId && documentClasses.includes(documentClass));
}
