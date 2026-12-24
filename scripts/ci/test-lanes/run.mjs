import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { NIGHTLY_BROWSER, NIGHTLY_TOOLS, repoRoot, repositoryLanes } from './membership.mjs';

// A tool's tests read their package, so they run from its directory; the others from the root.
const homes = ['tools/review-evidence-console', 'packages/qa', 'apps/web'];
const homeOf = file => homes.find(home => file.startsWith(`${home}/`)) ?? '.';

function runTools(files) {
  const loader = createRequire(join(repoRoot, 'packages/database/package.json')).resolve('tsx');
  const reporter = join(repoRoot, 'scripts/ci/db-lanes/contract-reporter.mjs');
  const args = ['--import', loader, '--test', '--test-concurrency=4'];
  // The second reporter names each file with its executed cases, a file with none included.
  args.push('--test-reporter=spec', '--test-reporter-destination=stdout');
  args.push(`--test-reporter=${reporter}`, '--test-reporter-destination=stderr');
  const failed = ['.', ...homes].filter(home => {
    const cwd = join(repoRoot, home);
    const selected = files
      .filter(file => homeOf(file) === home)
      .map(file => relative(cwd, join(repoRoot, file)));
    if (!selected.length) return false;
    return spawnSync(process.execPath, [...args, ...selected], { cwd, stdio: 'inherit' }).status;
  });
  return files.length && !failed.length ? 0 : 1;
}

const SET_ASIDE = '@quarantine|@legacy';
// A spec with this tag closes a switch of the whole tenant, so it never runs beside another spec.
const CLOSES_SWITCH = '@closes-switch';

function runBrowser(specs, inverted, extra) {
  const playwright = (...args) =>
    spawnSync(
      'pnpm',
      ['--filter', '@interdomestik/web', 'exec', 'playwright', 'test', ...specs, ...args].concat(
        '--project=ks-sq',
        '--project=mk-mk',
        '--project=pilot-mk'
      ),
      { cwd: repoRoot, stdio: 'inherit' }
    ).status ?? 1;
  // A sharded run passes with zero selected tests; the unsharded list fails on an empty selection.
  const beside = `--grep-invert=${inverted}|${CLOSES_SWITCH}`;
  const listed = playwright(beside, '--list', '--reporter=dot');
  if (listed) return listed;
  // This pass goes first and keeps its artifacts apart, so that the report of the large pass stays.
  const alone = playwright(
    `--grep=${CLOSES_SWITCH}`,
    `--grep-invert=${inverted}`,
    ...extra,
    '--workers=1',
    '--output=test-results/artifacts-closes-switch',
    '--pass-with-no-tests'
  );
  const together = playwright(beside, ...extra);
  return together || alone;
}

const [mode, ...extra] = process.argv.slice(2);
if (mode === 'regression') {
  // By hand: every spec of the tenant projects, the gate's included.
  process.exitCode = runBrowser([], `${SET_ASIDE}|@smoke`, extra);
} else {
  const { lanes } = repositoryLanes();
  if (mode === 'tools') process.exitCode = runTools(lanes.get(NIGHTLY_TOOLS) ?? []);
  else if (mode === 'browser') {
    const specs = (lanes.get(NIGHTLY_BROWSER) ?? []).map(file => relative('apps/web', file));
    process.exitCode = specs.length ? runBrowser(specs, SET_ASIDE, extra) : 1;
  } else throw new Error('Expected a lane: tools, browser or regression');
}
