import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import yaml from 'js-yaml';
import { repoRoot } from './inventory.mjs';
import { protectedLanes } from './protected-lanes.mjs';

export function scratch(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'db-lanes-')));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  return root;
}

export function fixtureSource(name) {
  return readFileSync(join(import.meta.dirname, 'tests', 'fixtures', `${name}.txt`), 'utf8');
}

export function fixtureEnvironment(overrides) {
  const env = { ...process.env, ...overrides };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

export function runNodeFixture(args, cwd, env = fixtureEnvironment()) {
  return spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8' });
}

export const pgEnvironmentKeys = fixtureSource('pg-environment-keys').trim().split('\n');

export function copyProtectedSelectors(root) {
  for (const file of [
    '.github/workflows/ci.yml',
    'apps/web/package.json',
    'package.json',
    'packages/database/package.json',
    'packages/domain-claims/package.json',
    'packages/domain-communications/package.json',
    'packages/domain-membership-billing/package.json',
    'packages/domain-users/package.json',
    'scripts/run-staff-detail-rls.mjs',
  ]) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    cpSync(join(repoRoot, file), join(root, file));
  }
  updateWorkflow(root, workflow => {
    delete workflow.jobs.unit.if;
    delete workflow.jobs.unit.steps.find(step => step.name === 'Coverage Gate').if;
  });
}

export function copyLaneRunner(root) {
  const pathGuard = 'packages/database/src/release-migration-path.mts';
  mkdirSync(dirname(join(root, pathGuard)), { recursive: true });
  cpSync(join(repoRoot, pathGuard), join(root, pathGuard));
  cpSync(join(repoRoot, 'scripts/ci/pool-proof'), join(root, 'scripts/ci/pool-proof'), {
    recursive: true,
  });
  for (const name of ['suite-run', 'suite-surface', 'test-shards', 'test-scratch']) {
    const file = `scripts/ci/contract-${name}.mjs`;
    cpSync(join(repoRoot, file), join(root, file));
  }
  for (const helper of [
    'screen-contract/registry-lanes',
    'screen-contract/paths',
    'server-mutation/ast',
    'server-mutation/ast-bindings',
  ]) {
    const file = 'scripts/ci/' + helper + '.mjs';
    mkdirSync(dirname(join(root, file)), { recursive: true });
    cpSync(join(repoRoot, file), join(root, file));
  }
  const ordering = 'scripts/ci/db-access-order.mjs';
  cpSync(join(repoRoot, ordering), join(root, ordering));
  for (const file of [
    'scripts/ci/tenant-guard/a1-reset-admission.mjs',
    'scripts/ci/tenant-guard/c1-admission-successor.mjs',
    'scripts/ci/tenant-guard/c1-admissions-document-w3d.mjs',
    'scripts/ci/tenant-guard/contracts.mjs',
    'scripts/ci/tenant-guard/feature-admissions.mjs',
    'scripts/ci/tenant-guard/manifest.mjs',
    'scripts/ci/tenant-guard/modules.mjs',
    'scripts/ci/tenant-guard/office-driver.mjs',
    'scripts/ci/tenant-guard/package-exports.mjs',
    'scripts/ci/tenant-guard/privileged.mjs',
    'scripts/ci/tenant-guard/rate-book-admissions.mjs',
    'scripts/ci/tenant-guard/rate-verification-release-admissions.mjs',
    'scripts/ci/tenant-guard/resolution.mjs',
    'scripts/ci/tenant-guard/rules-digest.mjs',
    'scripts/ci/tenant-guard/scopes.mjs',
    'scripts/ci/tenant-guard/seed-tls-computed-loaders.mjs',
    'scripts/ci/tenant-guard/seed-tls-global-loaders.mjs',
    'scripts/ci/tenant-guard/seed-tls-import-graph.mjs',
    'scripts/ci/tenant-guard/sources.mjs',
    'scripts/ci/tenant-guard/storage-receipt-admission.mjs',
    'scripts/ci/tenant-guard/storage-receipt-prerequisite.mjs',
    'scripts/ci/tenant-guard/syntax.mjs',
    'scripts/ci/tenant-guard/vehicle-evidence-admissions.mjs',
    'scripts/ci/tenant-guard/wp08-payment-admissions.mjs',
  ]) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    cpSync(join(repoRoot, file), join(root, file));
  }
  const directory = 'scripts/ci/db-lanes';
  cpSync(join(repoRoot, directory), join(root, directory), {
    recursive: true,
    filter: file => !file.endsWith('.json'),
  });
  symlinkSync(
    join(repoRoot, 'packages/database/node_modules'),
    join(root, 'packages/database/node_modules')
  );
}

const workflowPath = '.github/workflows/ci.yml';
export const project = 'packages/domain-users';
export const configPath = `${project}/vitest.config.ts`;
export const suite = `${project}/src/admin/get-users.rls.test.ts`;
export const mockSuite = fixtureSource('mocked-vitest-suite');

export function updateWorkflow(root, update) {
  const file = join(root, workflowPath);
  const workflow = yaml.load(readFileSync(file, 'utf8'));
  update(workflow);
  writeFileSync(file, yaml.dump(workflow));
}

export function inventoryFixture(t, extra = []) {
  const root = scratch(t);
  copyProtectedSelectors(root);
  cpSync(join(repoRoot, configPath), join(root, configPath));
  symlinkSync(join(repoRoot, 'node_modules'), join(root, 'node_modules'));
  symlinkSync(join(repoRoot, project, 'node_modules'), join(root, project, 'node_modules'));
  const file = 'scripts/pilot/local-container.rls.test.ts';
  const exclusions = [
    {
      file,
      reason: 'Starts its own container.',
      owner: 'Database',
      removeWhen: 'The suite can use the job service.',
    },
  ];
  const fixtures = new Map([
    ...protectedLanes(root).flatMap(lane => lane.files.map(file => [file, ''])),
    [file, ''],
    [suite, mockSuite],
    ['scripts/ci/db-lanes/exclusions.json', JSON.stringify(exclusions)],
    ...extra,
  ]);
  for (const [file, source] of fixtures) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), source);
  }
  for (const directory of [
    'apps/web',
    'packages/domain-claims',
    'packages/domain-membership-billing',
  ]) {
    const modules = `${directory}/node_modules`;
    symlinkSync(join(repoRoot, modules), join(root, modules));
  }
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  git('add', '--', ...fixtures.keys());
  return root;
}
