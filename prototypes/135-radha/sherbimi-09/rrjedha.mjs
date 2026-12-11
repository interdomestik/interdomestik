export const reviewer = 'JUR-PROVË-09';
export const lawyer = 'AV-PROVË-09';
export const courtCase = 'GJ-PROVË-009';
export const required = Object.freeze([
  'refusal','viability','limitation','evidence','conflict','authority','preLitigation','lawyerAssignment',
]);
const bases = ['officialRefusal','noResponseAfterDeadline','evidencedLowOffer'];
const preLitigationOutcomes = ['stepsExhausted','stepsWaived'];
const verified = Object.freeze({
  ...Object.fromEntries(required.map(key=>[key,true])),
  basis:'officialRefusal',
  preLitigation:'stepsExhausted',
  lawyerAssignment:lawyer,
});
const missing = required.map(key=>[key,Object.freeze({...verified,[key]:false})]);
export const examples = Object.freeze({
  ready:verified,
  refusalOnly:Object.freeze({refusal:true,basis:'officialRefusal'}),
  noResponseAfterDeadline:Object.freeze({...verified,basis:'noResponseAfterDeadline'}),
  evidencedLowOffer:Object.freeze({...verified,basis:'evidencedLowOffer'}),
  stepsWaived:Object.freeze({...verified,preLitigation:'stepsWaived'}),
  ...Object.fromEntries(missing),
});
const lines = Object.freeze([
  Object.freeze({ label:'preparationCost', amount:400 }),
  Object.freeze({ label:'lawyerFee', amount:1200 }),
  Object.freeze({ label:'courtFee', amount:800 }),
]);
export const proposedCost = Object.freeze({
  currency:'MKD', lines, total:lines.reduce((total,line)=>total+line.amount,0),
});

export function blockers(checks) {
  return required.filter(key => {
    if (key === 'preLitigation') return !preLitigationOutcomes.includes(checks?.preLitigation);
    if (key === 'lawyerAssignment') return checks?.lawyerAssignment !== lawyer;
    return checks?.[key] !== true || key === 'refusal' && !bases.includes(checks.basis);
  });
}

export function simulateFiling({member,checks,approval,costApproval,requested} = {}) {
  if (!member?.ref || blockers(checks).length || approval!==true ||
      costApproval!==true || requested!==true) return null;
  return {
    ref:member.ref, courtCase, reviewer, lawyer:checks.lawyerAssignment, basis:checks.basis,
    preLitigation:checks.preLitigation, cost:proposedCost,
    history:['review','appointment','memberApproval','costApproval','filing','deadline','evidence'],
  };
}

export function followUp(filing, requested) {
  if (!filing || filing.courtCase!==courtCase || !Array.isArray(filing.history) || !filing.history.includes('filing') || requested!==true) return null;
  return {...filing,history:[...new Set([...filing.history,'judgment','appeal','enforcement'])]};
}
