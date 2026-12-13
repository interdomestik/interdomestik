import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import yaml from 'js-yaml';
import { requiredAuditMatrix } from './workflow-selectors.mjs';

const sha = /^[a-f0-9]{40}$/u;
const workflows = [
  '.github/workflows/ci.yml',
  '.github/workflows/ci-audit-contracts.yml',
  '.github/actions/ci-audit-verdict/action.yml',
];
const evidencePaths = [
  /^\.github\/workflows\/(?:ci|ci-audit-contracts|database-lanes)\.yml$/u,
  /^\.github\/actions\/(?:ci-audit-verdict|setup|validation-surface)\//u,
  /^scripts\/ci\/(?:db-lanes\/|contract-|hosted-audit-|setup-private-node-cache\.mjs$)/u,
  /(?:^|\/)package\.json$/u,
  /^(?:pnpm-(?:lock|workspace)\.yaml$|\.(?:npmrc|nvmrc)$|patches\/)/u,
];
const selectorFiles = [
  'contract-suite-run.mjs',
  'contract-suite-surface.mjs',
  'contract-test-shards.mjs',
  'contract-test-scratch.mjs',
  'contract-tooling-only.json',
];
const gitEnv = {
  PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
  GIT_NO_LAZY_FETCH: '1',
  GIT_NO_REPLACE_OBJECTS: '1',
};

function selectFromBase(root, readBase, env) {
  const snapshot = mkdtempSync(join(tmpdir(), 'db-audit-base-'));
  try {
    const scripts = join(snapshot, 'scripts/ci');
    mkdirSync(scripts, { recursive: true });
    for (const file of selectorFiles) {
      writeFileSync(join(scripts, file), readBase(`scripts/ci/${file}`));
    }
    const moduleUrl = file => JSON.stringify(pathToFileURL(join(scripts, file)).href);
    const program = `
      import { selectRepository } from ${moduleUrl('contract-suite-surface.mjs')};
      import { productContractSelector } from ${moduleUrl('contract-suite-run.mjs')};
      import { contractTestPlan } from ${moduleUrl('contract-test-shards.mjs')};
      const root = process.cwd();
      const { lane, reason } = selectRepository({ root });
      // Only an identified product or full PR selection earns credit.
      const product = lane === 'product' && reason === 'product-paths-only';
      const full = lane === 'full' && reason === 'path-outside-product-roots';
      if (product || full) {
        const files = Object.values(contractTestPlan(root).shards).flat();
        const selected = product ? productContractSelector()(files) : files;
        process.stdout.write(JSON.stringify(selected));
      } else {
        process.stdout.write('[]');
      }
    `;
    const selected = JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', program], {
        cwd: root,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 30_000,
      })
    );
    return Array.isArray(selected) && selected.every(file => typeof file === 'string')
      ? selected
      : [];
  } finally {
    rmSync(snapshot, { recursive: true, force: true });
  }
}

// Audit credit is a selection, computed for the tested merge. The required audit owns execution.
export function selectedAuditContracts(root, env = process.env) {
  const {
    GITHUB_EVENT_NAME,
    GITHUB_BASE_REF,
    GITHUB_HEAD_REF,
    GITHUB_SHA,
    BASE_SHA,
    HEAD_SHA,
    PR_DRAFT,
  } = env;
  if (
    GITHUB_EVENT_NAME !== 'pull_request' ||
    GITHUB_BASE_REF !== 'main' ||
    !GITHUB_HEAD_REF ||
    GITHUB_HEAD_REF === 'codex/ida-t115-od17-performance-proof' ||
    PR_DRAFT !== 'false' ||
    ![BASE_SHA, HEAD_SHA, GITHUB_SHA].every(value => typeof value === 'string' && sha.test(value))
  )
    return [];

  const git = (...args) =>
    execFileSync('/usr/bin/git', args, {
      cwd: root,
      env: gitEnv,
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30_000,
    });
  try {
    if (
      git('rev-list', '--parents', '-1', 'HEAD').trim() !== `${GITHUB_SHA} ${BASE_SHA} ${HEAD_SHA}`
    )
      return [];
    const changed = range =>
      git(
        'diff',
        '--name-only',
        '-z',
        '--no-ext-diff',
        '--no-renames',
        '--no-relative',
        '--ignore-submodules=none',
        range,
        '--'
      ).split('\0');
    if (
      [...changed(`${BASE_SHA}...${HEAD_SHA}`), ...changed(`${BASE_SHA}..${GITHUB_SHA}`)].some(
        file => evidencePaths.some(pattern => pattern.test(file))
      )
    )
      return [];

    const readBase = file => git('show', `${BASE_SHA}:${file}`);
    if (!requiredAuditMatrix(...workflows.map(file => yaml.load(readBase(file))))) return [];
    return selectFromBase(root, readBase, {
      ...gitEnv,
      EVENT_NAME: GITHUB_EVENT_NAME,
      BASE_SHA,
      HEAD_SHA,
      PR_DRAFT,
    });
  } catch {
    // Failed Git reads, unsupported workflow/selector data or planner errors leave the full fallback.
    return [];
  }
}
