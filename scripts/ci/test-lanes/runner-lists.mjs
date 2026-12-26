import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, matchesGlob, relative } from 'node:path';
import { vitestProjects } from '../db-lanes/coverage-lane.mjs';

// What the runners themselves select. No file name or source text is judged here.

export const SET_ASIDE = '@quarantine|@legacy';
// A spec with this tag closes a switch of the whole tenant, so it never runs beside another spec.
export const CLOSES_SWITCH = '@closes-switch';
// The c1 specs work in the pilot tenant on its own host; the c2 specs choose their own actor and host.
// Playwright matches a pattern against "project file title".
export const OTHER_TENANT = String.raw`(ks-sq|mk-mk) \S*pilot/c1-|pilot-mk \S*pilot/c2-`;
export const NIGHTLY_PROJECTS = ['--project=ks-sq', '--project=mk-mk', '--project=pilot-mk'];

// The environment is the lane's: a setting of the caller must not switch on a case that waits for it.
const laneEnvironment = env => ({
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  CI: 'true',
  GITHUB_ACTIONS: 'true',
  DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/interdomestik_test',
  BETTER_AUTH_SECRET: 'test-secret-for-ci-only-do-not-use-in-production',
  ...env,
});

const everyCase = suite => [
  ...(suite.specs ?? []).flatMap(spec => spec.tests),
  ...(suite.suites ?? []).flatMap(everyCase),
];

/** The spec files of a Playwright report that have a case which is not set to be skipped. */
export function runnableSpecs(report, root) {
  if (report.errors?.length) throw new Error(`Playwright: ${report.errors[0].message}`);
  return report.suites
    .filter(suite => everyCase(suite).some(({ expectedStatus }) => expectedStatus !== 'skipped'))
    .map(suite => relative(root, join(report.config.rootDir, suite.file)));
}

/** The browser specs that `playwright test` with these arguments would run, as Playwright lists them. */
export function listBrowserSpecs(root, args, env = {}, project = 'apps/web') {
  const manifest = createRequire(join(root, project, 'package.json'));
  const playwright = manifest.resolve('@playwright/test/cli');
  const temp = mkdtempSync(join(tmpdir(), 'test-lanes-list-'));
  const file = join(temp, 'report.json');
  try {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [playwright, 'test', ...args, '--no-deps', '--list', '--reporter=json'],
      {
        cwd: join(root, project),
        encoding: 'utf8',
        env: laneEnvironment({ ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: file }),
      }
    );
    if (status !== 0)
      throw new Error(`Playwright cannot list ${args.join(' ')}: ${stderr}${stdout}`);
    const specs = runnableSpecs(JSON.parse(readFileSync(file, 'utf8')), realpathSync(root));
    if (!specs.length) throw new Error(`empty selection: playwright test ${args.join(' ')}`);
    return new Set(specs);
  } finally {
    rmSync(temp, { force: true, recursive: true });
  }
}

// What a package may change of Vitest's own settings. These choose the files, which Vitest
// answers itself, or how they run; a name pattern, a tag filter, a shard or a setting of tomorrow is refused.
const KNOWN_SETTINGS = new Set(
  `api c config coverage environment env exclude fileParallelism forceRerunTriggers globals include maxWorkers pool
  setupFiles testTimeout`.split(/\s+/u)
);

/** The test files of a package in which Vitest selects at least one case with these options. */
export function listSourceTests(root, project, options = []) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [join(import.meta.dirname, 'vitest-cases.mjs'), ...options],
    { cwd: join(root, project), encoding: 'utf8', env: laneEnvironment(), maxBuffer: 1 << 26 }
  );
  if (status !== 0) throw new Error(`Vitest cannot list ${project}: ${stderr.slice(-2000)}`);
  const { settings, files } = JSON.parse(stdout.trim().split('\n').at(-1));
  const unknown = settings.filter(name => !KNOWN_SETTINGS.has(name));
  if (unknown.length)
    throw new Error(`${project}: the Vitest setting ${unknown.join(', ')} is not known`);
  return new Set(files.map(file => relative(realpathSync(root), file)));
}

/** The source tests that the invocations of the coverage gate select. */
export function coverageFiles(root, candidates, read, invocations) {
  const covered = [...vitestProjects(candidates)].flatMap(([project, own]) => {
    const { name, scripts } = JSON.parse(read(`${project}/package.json`));
    const runs = ({ filter, runner }) =>
      matchesGlob(name, filter) &&
      (runner !== 'test:unit' || scripts?.['test:unit'] === 'vitest run');
    return invocations.filter(runs).flatMap(({ vitestOptions }) => {
      const listed = listSourceTests(root, project, vitestOptions);
      return own.filter(file => listed.has(file));
    });
  });
  return new Set(covered);
}
