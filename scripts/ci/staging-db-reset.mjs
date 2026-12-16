import { createHash } from 'node:crypto';

const repository = 'interdomestik/interdomestik';
const branch = 'refs/heads/main';
const workflow = `${repository}/.github/workflows/staging-db-reset.yml@${branch}`;
const commitSha = /^[0-9a-f]{40}$/u;

export const resetManifest = Object.freeze({
  projectRef: 'wqfdihmugkesueisnpdy',
  exportSha256: '77b11b602031185c386ff21f55aba8d703866407c42b864753dc1c5ec11b64ce',
  catalogSha256: '84f011ac5ef8c26dd7250520bfae71cec560ebc177ca7a8f27056f1f5215ca4b',
  classificationSha256: 'f86d6a71db07f9cadb7b8de207d8fd296a8d1f185bffd2e93c52837c98ce0bfd',
  disposition: 'hold',
});

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return (
      '{' +
      Object.keys(value)
        .sort((left, right) => Number(left > right) - Number(left < right))
        .map(key => JSON.stringify(key) + ':' + canonical(value[key]))
        .join(',') +
      '}'
    );
  }
  return JSON.stringify(value);
}

export function catalogSha256(catalog) {
  return createHash('sha256').update(canonical(catalog)).digest('hex');
}

export function stagingResetAdmission(env) {
  if (
    env.GITHUB_REPOSITORY !== repository ||
    env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    env.GITHUB_REF !== branch ||
    env.GITHUB_WORKFLOW_REF !== workflow ||
    env.GITHUB_RUN_ATTEMPT !== '1' ||
    !commitSha.test(env.GITHUB_SHA ?? '') ||
    env.STAGING_RESET_APPROVED_HEAD !== env.GITHUB_SHA
  ) {
    return 'RESET_DISPATCH_REFUSED';
  }
  if (env.STAGING_RESET_PROJECT_REF !== resetManifest.projectRef) return 'RESET_TARGET_REFUSED';
  if (env.STAGING_RESET_MANIFEST_SHA256 !== resetManifest.exportSha256) {
    return 'RESET_MANIFEST_DRIFT';
  }
  // The checked-in manifest identifies blockers. Workflow approval and secrets cannot lift it.
  return 'RESET_MANIFEST_HOLD';
}

const digest = /^[0-9a-f]{64}$/u;
const id = /^[1-9][0-9]{0,19}$/u;
const actor = /^[a-z0-9][a-z0-9-]{0,38}$/iu;
export const resetRef = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(value);

export function requireReset(condition, code = 'RESET_CONTROL_REFUSED') {
  if (!condition) throw new Error(code);
}

export function resetDispatchIdentity(env, head, mode) {
  const job = mode === 'reader' ? 'staging-reset-readback' : 'staging-reset';
  const path = mode === 'reader' ? 'staging-db-reset-readback' : 'staging-db-reset';
  const workflowRef = `${repository}/.github/workflows/${path}.yml@${branch}`;
  requireReset(
    env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === repository &&
    env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === branch &&
    env.GITHUB_WORKFLOW_REF === workflowRef && env.GITHUB_WORKFLOW_SHA === head &&
    env.GITHUB_JOB === job && env.GITHUB_SHA === head && commitSha.test(head ?? '') &&
    env.STAGING_RESET_APPROVED_HEAD === head && id.test(env.GITHUB_RUN_ID ?? '') &&
    env.GITHUB_RUN_ATTEMPT === '1' && actor.test(env.GITHUB_ACTOR ?? '') &&
    env.GITHUB_ACTOR === env.GITHUB_TRIGGERING_ACTOR,
    'RESET_DISPATCH_REFUSED'
  );
  return { repository, workflow: workflowRef, job, head, runId: env.GITHUB_RUN_ID, attempt: 1,
    operator: env.GITHUB_ACTOR };
}

export function requireLive(deadline, now) {
  requireReset(now() < deadline, 'RESET_APPROVAL_EXPIRED');
}

function parsePacket(text) {
  try {
    requireReset(typeof text === 'string' && Buffer.byteLength(text) <= 24000);
    return JSON.parse(text);
  } catch {
    throw new Error('RESET_APPROVAL_REFUSED');
  }
}

const seals = ['exportSha256', 'catalogSha256', 'journalSha256', 'ledgerSha256', 'sqlSha256',
  'preStateSha256', 'preservationSha256', 'dispositionSha256', 'backupSha256', 'restoreSha256',
  'primaryLineageSha256', 'providerFenceSha256', 'authoritySha256', 'grantDefinitionSha256',
  'markerSha256', 'provenanceKeySha256'];

export function resetSealBindings(packet) {
  return Object.fromEntries(
    [...seals, 'projectRef', 'targetSha256', 'resetHead', 'fenceGeneration', 'ledgerCount', 'markerState']
      .map(field => [field, packet[field]])
  );
}

export const matches = (expected, record) =>
  Object.entries(expected).every(([field, value]) => record?.[field] === value);

export function resetApproval({ env, head, text, target, journal, now, mode }) {
  const context = resetDispatchIdentity(env, head, mode);
  const packet = parsePacket(text);
  const deadline = Date.parse(packet?.expiresAt);
  const at = now();
  requireReset(
    matches(context, packet) && resetRef(packet.approvalId) &&
    actor.test(packet.reviewer ?? '') && packet.reviewer.toLowerCase() !== context.operator.toLowerCase() &&
    at < deadline && deadline - at <= 3600000 &&
    packet.projectRef === resetManifest.projectRef && target.projectRef === packet.projectRef &&
    target.host === `db.${packet.projectRef}.supabase.co` && target.port === 5432 &&
    target.database === 'postgres' && id.test(target.databaseOid) && id.test(target.systemIdentifier) &&
    Number.isInteger(target.timeline) && target.timeline > 0 &&
    target.executor?.name === 'postgres' && id.test(target.executor.oid) &&
    /^[a-z][a-z0-9_-]{0,62}$/u.test(target.reader?.name ?? '') &&
    target.reader.name !== target.executor.name && id.test(target.reader.oid) &&
    target.reader.oid !== target.executor.oid &&
    ['absent', 'preserved'].includes(packet.markerState) &&
    id.test(packet.fenceGeneration) && seals.every(field => digest.test(packet[field] ?? '')) &&
    packet.targetSha256 === catalogSha256(target) &&
    packet.journalSha256 === journal.journalSha256 &&
    packet.ledgerSha256 === journal.ledgerSha256 && packet.sqlSha256 === journal.sqlSha256 &&
    Number.isInteger(packet.ledgerCount) && packet.ledgerCount >= 115 && packet.ledgerCount <= 127 &&
    digest.test(target.caFingerprint ?? '') && packet.resetHead === head &&
    (mode === 'reader' ? resetRef(packet.reservationRef) &&
      packet.reservationRef === env.STAGING_RESET_RESERVATION_REF :
      env.STAGING_RESET_PROJECT_REF === packet.projectRef &&
      env.STAGING_RESET_MANIFEST_SHA256 === packet.exportSha256),
    'RESET_APPROVAL_REFUSED'
  );
  return { packet, deadline, context };
}
