import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { NIGHTLY_BROWSER, NIGHTLY_TOOLS, repoRoot, repositoryLanes } from './membership.mjs';

// A tool's tests read their package, so they run from its directory; the others from the root.
const homes = ['tools/review-evidence-console', 'packages/qa', 'apps/web'];
const homeOf = file => homes.find(home => file.startsWith(`${home}/`)) ?? '.';

/**
 * The exit code of a finished child. A child that a signal ended (out of memory, a time limit) or that
 * never started has no status, and that is a failure too.
 */
export function childExit(command, args, options) {
  const { error, signal, status } = spawnSync(command, args, options);
  if (error || signal) console.error(`${command} ended by ${signal ?? error.code}`);
  return status ?? 1;
}

export function runTools(files, root = repoRoot) {
  const loader = createRequire(join(repoRoot, 'packages/database/package.json')).resolve('tsx');
  const reporter = join(repoRoot, 'scripts/ci/db-lanes/contract-reporter.mjs');
  const args = ['--test', '--test-concurrency=4'];
  // The second reporter names each file with its executed cases, a file with none included.
  args.push('--test-reporter=spec', '--test-reporter-destination=stdout');
  args.push(`--test-reporter=${reporter}`, '--test-reporter-destination=stderr');
  // Started from a test, a runner would report to that test instead of running.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = (home, node, selected) => {
    if (!selected.length) return true;
    const cwd = join(root, home);
    const paths = selected.map(file => relative(cwd, join(root, file)));
    return (
      childExit(process.execPath, [...node, ...args, ...paths], { cwd, env, stdio: 'inherit' }) ===
      0
    );
  };
  // Only TypeScript needs the loader. It gives a module that is both imported and required two
  // instances, so a .mjs test that shares state with its subject is red under it.
  const passed = ['.', ...homes].flatMap(home => {
    const own = files.filter(file => homeOf(file) === home);
    return [
      run(
        home,
        [],
        own.filter(file => !file.endsWith('.ts'))
      ),
      run(
        home,
        ['--import', loader],
        own.filter(file => file.endsWith('.ts'))
      ),
    ];
  });
  return files.length && passed.every(Boolean) ? 0 : 1;
}

const SET_ASIDE = '@quarantine|@legacy';
// A spec with this tag closes a switch of the whole tenant, so it never runs beside another spec.
const CLOSES_SWITCH = '@closes-switch';
// The c1 specs work in the pilot tenant on its own host; the c2 specs choose their own actor and host.
// Playwright matches a pattern against "project file title".
const OTHER_TENANT = String.raw`(ks-sq|mk-mk) \S*pilot/c1-|pilot-mk \S*pilot/c2-`;

function runBrowser(specs, setAside, extra) {
  const inverted = `${setAside}|${OTHER_TENANT}`;
  const playwright = (...args) =>
    childExit(
      'pnpm',
      ['--filter', '@interdomestik/web', 'exec', 'playwright', 'test', ...specs, ...args].concat(
        '--project=ks-sq',
        '--project=mk-mk',
        '--project=pilot-mk'
      ),
      { cwd: repoRoot, stdio: 'inherit' }
    );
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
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
}
