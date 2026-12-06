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
