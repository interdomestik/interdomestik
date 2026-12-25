import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

// What the runners themselves select. No file name or source text is judged here.

export const SET_ASIDE = '@quarantine|@legacy';
// A spec with this tag closes a switch of the whole tenant, so it never runs beside another spec.
export const CLOSES_SWITCH = '@closes-switch';
// The c1 specs work in the pilot tenant on its own host; the c2 specs choose their own actor and host.
// Playwright matches a pattern against "project file title".
export const OTHER_TENANT = String.raw`(ks-sq|mk-mk) \S*pilot/c1-|pilot-mk \S*pilot/c2-`;
export const NIGHTLY_PROJECTS = ['--project=ks-sq', '--project=mk-mk', '--project=pilot-mk'];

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

/**
 * The browser specs that `playwright test` with these arguments would run, as Playwright lists them.
 * The environment is the lane's: a setting of the caller must not switch on a case that waits for it.
 */
export function listBrowserSpecs(root, args, env = {}, project = 'apps/web') {
  const temp = mkdtempSync(join(tmpdir(), 'test-lanes-list-'));
  const file = join(temp, 'report.json');
  try {
    const { status, stdout, stderr } = spawnSync(
      'pnpm',
      ['exec', 'playwright', 'test', ...args, '--no-deps', '--list', '--reporter=json'],
      {
        cwd: join(root, project),
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          CI: '1',
          DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/interdomestik_test',
          BETTER_AUTH_SECRET: 'test-secret-for-ci-only-do-not-use-in-production',
          ...env,
          PLAYWRIGHT_JSON_OUTPUT_FILE: file,
        },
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
