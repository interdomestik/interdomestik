export const day = 24 * 60 * 60 * 1000;
export const memberTenant = 'MK-MEMBER';
export const owner = Object.freeze({id:'KO-PROVË-10',role:'caseOwner',tenant:memberTenant});
export const partner = Object.freeze({id:'AV-PROVË-10',role:'externalLawyer',tenant:'PARTNER-PROVË-10'});
export const documents = Object.freeze(['caseSummary','mandate']);
export const actions = Object.freeze(['viewDocument','statusUpdate','returnProduct']);
export const required = Object.freeze(['agreement','jurisdiction','confidentiality','processing','conflict','owner','mandate']);
const verified = Object.freeze(Object.fromEntries(required.map(key=>[key,true])));
const variants = required.map(key=>[key,Object.freeze({...verified,[key]:false})]);
export const examples = Object.freeze({ready:verified,...Object.fromEntries(variants)});
const activeStates = ['active','updated','returned'];
const openStates = ['dispatched','acknowledged',...activeStates];

export function blockers(checks) {
  return required.filter(key=>checks?.[key]!==true);
}

function matches(actor, reference) {
  return actor?.id===reference.id && actor.role===reference.role && actor.tenant===reference.tenant;
}

export function dispatch({member,checks,memberApproved,requested,now} = {}) {
  if (!member?.ref || member.tenant!==memberTenant || blockers(checks).length ||
      memberApproved!==true || requested!==true || !Number.isSafeInteger(now)) return null;
  return {
    state:'dispatched', ref:member.ref, memberTenant:member.tenant, owner:owner.id,
    lawyer:partner.id, partnerTenant:partner.tenant, startedAt:now, acceptedAt:null, expiresAt:now+day,
    documents, actions, workProduct:null, entries:['dispatch'],
  };
}

const identifiable = record => record?.lawyer===partner.id && record.partnerTenant===partner.tenant &&
  record.memberTenant===memberTenant && record.owner===owner.id && Boolean(record.ref) &&
  Number.isSafeInteger(record.expiresAt) && Number.isSafeInteger(record.startedAt) &&
  Array.isArray(record.entries) && Array.isArray(record.documents) && Array.isArray(record.actions);

export function canAccess(record,actor,request,now) {
  if (!identifiable(record) || !activeStates.includes(record.state) || !matches(actor,partner) ||
      !Number.isSafeInteger(now) || !Number.isSafeInteger(record.acceptedAt) || now<record.acceptedAt || now>=record.expiresAt ||
      !request || record.ref!==request.caseRef || record.memberTenant!==request.targetTenant ||
      !record.actions.includes(request.action) || !actions.includes(request.action)) return false;
  return request.action==='viewDocument'
    ? documents.includes(request.document) && record.documents.includes(request.document)
    : request.document===undefined && record.state!=='returned';
}

const steps = Object.freeze({
  acknowledge:{from:['dispatched'],actor:partner,to:'acknowledged',event:'acknowledgment'},
  accept:{from:['acknowledged'],actor:partner,to:'active',event:'scopeAccepted'},
  update:{from:['active'],actor:partner,to:'updated',event:'statusUpdated',access:'statusUpdate'},
  return:{from:['active','updated'],actor:partner,to:'returned',event:'returned',access:'returnProduct'},
  close:{from:['returned'],actor:owner,to:'closed',event:'closed'},
  revoke:{from:openStates,actor:owner,to:'revoked',event:'revoked'},
  expire:{from:openStates,actor:owner,to:'expired',event:'expired'},
});

export function transition(record,event,actor,now) {
  const step = Object.hasOwn(steps,event) ? steps[event] : null;
  if (!step || !identifiable(record) || !step.from.includes(record.state) || !matches(actor,step.actor) ||
      !Number.isSafeInteger(now) || now<record.startedAt || (event==='expire')!==(now>=record.expiresAt)) return null;
  if (step.access && !canAccess(record,actor,{caseRef:record.ref,targetTenant:record.memberTenant,action:step.access},now)) return null;
  return {
    ...record, state:step.to, entries:[...record.entries,step.event],
    acceptedAt:event==='accept' ? now : record.acceptedAt,
    workProduct:event==='return' ? 'RAP-PROVË-10' : record.workProduct,
  };
}
