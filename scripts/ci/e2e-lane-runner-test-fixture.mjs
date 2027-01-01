import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import baseline from './fixtures/mk-gate-expected-skips.json' with { type: 'json' };

const runnerUrl = new URL('../run-e2e-lane.mjs', import.meta.url);
export const head = 'a1'.repeat(20);

// Execute the runner with host preparation, Git and Playwright stubbed out.
const laneProbe = `
  import { registerHooks } from 'node:module';
  Object.defineProperty(process, 'platform', { value: process.env.TEST_PLATFORM });
  // Supply workflow values to the runner without applying executable settings to Node startup.
  Object.assign(process.env, JSON.parse(process.env.TEST_WORKFLOW_ENV ?? '{}'));
  delete process.env.TEST_WORKFLOW_ENV;
  const stubs = {
    'node:child_process': \`
      import assert from 'node:assert/strict';
      export function execFileSync(command, args, options) {
        assert.equal(process.platform, 'darwin');
        assert.notEqual(process.env.GITHUB_ACTIONS, 'true');
        assert.equal(command, '/usr/bin/git');
        assert.deepEqual(args, ['rev-parse', '--verify', 'HEAD']);
        assert.equal(options.encoding, 'utf8');
        return '${head}\\\\n';
      }
    \`,
    './ci/ensure-local-test-hosts.mjs': 'export async function ensureLocalTestHosts() {}',
    './ci/run-detached-command.mjs': \`
      import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
      import path from 'node:path';
      export async function runDetachedCommand(command, args, { cwd, env }) {
        if (env.TEST_CAPTURE_DATABASE) {
          const { E2E_DATABASE_URL, E2E_DATABASE_URL_RLS, SMOKE_IDA_DATABASE_URL } = env;
          console.log(JSON.stringify({
            command, args, E2E_DATABASE_URL, E2E_DATABASE_URL_RLS, SMOKE_IDA_DATABASE_URL,
          }));
          return;
        }
        if (command !== 'pnpm' || !(args.includes('playwright') || args.includes('e2e:smoke'))) return;
        const report = env.PLAYWRIGHT_JSON_OUTPUT_FILE ?? null;
        const evidenceLane = env.PW_EVIDENCE_LANE ?? null;
        const exitCode = args.includes(env.TEST_FAIL_ARG) ? 17 : 0;
        const selectionEnv = env.TEST_CAPTURE_SELECTION_ENV ? {
          CI: env.CI,
          GITHUB_ACTIONS: env.GITHUB_ACTIONS,
          E2E_LANE: env.E2E_LANE,
          PW_FAST_GATES: env.PW_FAST_GATES,
          PW_EVIDENCE_LANE: env.PW_EVIDENCE_LANE,
        } : undefined;
        console.log(JSON.stringify({ args, report, evidenceLane, ci: env.CI, selectionEnv }));
        if (env.TEST_MK_ROOT && args.includes('e2e/setup.state.spec.ts') && env.TEST_SETUP_REPORT) {
          const file = path.join(cwd, 'apps/web/test-results/pr-gate/report.json');
          mkdirSync(path.dirname(file), { recursive: true });
          copyFileSync(env.TEST_SETUP_REPORT, file);
        }
        if (env.TEST_MK_ROOT && args.includes('e2e/gate') && env.TEST_MK_REPORT !== undefined) {
          const file = path.join(cwd, 'apps/web/test-results/pr-gate/report.json');
          mkdirSync(path.dirname(file), { recursive: true });
          copyFileSync(env.TEST_MK_REPORT, file);
        }
        if (report && env.TEST_REPORT_ROOT) {
          const fixturePath = file => {
            const relative = path.relative(cwd, file);
            if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('output outside the worktree');
            return path.join(env.TEST_REPORT_ROOT, relative);
          };
          const outputArg = args.findLast(arg => arg.startsWith('--output='));
          const outputDir = fixturePath(
            outputArg?.slice('--output='.length) ?? path.join(cwd, 'apps/web/test-results/artifacts')
          );
          // Playwright clears the selected output directory before running tests.
          rmSync(outputDir, { recursive: true, force: true });
          mkdirSync(outputDir, { recursive: true });
          const attachments = [];
          if (exitCode) {
            const trace = path.join(outputDir, 'trace.zip');
            writeFileSync(trace, 'failed gate trace');
            attachments.push({ name: 'trace', contentType: 'application/zip', path: trace });
          }
          const suites = [{ specs: [{ tests: [{ results: [{ attachments }] }] }] }];
          const file = fixturePath(report);
          mkdirSync(path.dirname(file), { recursive: true });
          writeFileSync(file, JSON.stringify({ exitCode, suites }));
        }
        if (exitCode) throw Object.assign(new Error('fixture Playwright failure'), { exitCode });
      }
    \`,
  };
  registerHooks({
    load(url, context, nextLoad) {
      if (url === ${JSON.stringify(runnerUrl.href)} && process.env.TEST_RUNNER_SOURCE) {
        return { format: 'module', source: process.env.TEST_RUNNER_SOURCE, shortCircuit: true };
      }
      return nextLoad(url, context);
    },
    resolve(specifier, context, nextResolve) {
      return nextResolve(Object.hasOwn(stubs, specifier)
        ? 'data:text/javascript,' + encodeURIComponent(stubs[specifier])
        : specifier, context);
    },
  });
`;

const preload = `data:text/javascript,${encodeURIComponent(laneProbe)}`;

export const mkReportFixture = {
  errors: [],
  suites: Object.entries(baseline.tests).map(([file, paths]) => {
    const suite = { title: file, specs: [], suites: [] };
    const skipPaths = new Set((baseline.skipped[file] ?? []).map(titles => JSON.stringify(titles)));
    for (const titles of paths) {
      const title = titles.at(-1);
      let parent = suite;
      for (const part of titles.slice(0, -1)) {
        let nested = parent.suites.find(child => child.title === part);
        if (!nested) {
          nested = { title: part, specs: [], suites: [] };
          parent.suites.push(nested);
        }
        parent = nested;
      }
      const skipped = skipPaths.has(JSON.stringify(titles));
      const expectedStatus = skipped ? 'skipped' : 'passed';
      parent.specs.push({
        file,
        title,
        tests: [
          {
            projectName: 'gate-mk-mk',
            status: skipped ? 'skipped' : 'expected',
            expectedStatus,
            results: [{ status: expectedStatus }],
          },
        ],
      });
    }
    return suite;
  }),
};
/**
 * @param {string} lane
 * @param {{ platform?: string, hosted?: boolean, ci?: string, env?: NodeJS.ProcessEnv, mkReport?: string | null, setupReport?: string }} [options]
 */
export function probeLane(
  lane,
  {
    platform = 'darwin',
    hosted = false,
    ci,
    env = {},
    mkReport = JSON.stringify(mkReportFixture),
    setupReport,
  } = {}
) {
  const mkRoot =
    (lane === 'pr-mk-contract' || lane === 'pr-ks') && hosted
      ? mkdtempSync(path.join(tmpdir(), 'mk-lane-report-'))
      : null;
  const runnerPath = fileURLToPath(runnerUrl);
  if (mkRoot) {
    const source = env.TEST_RUNNER_SOURCE ?? readFileSync(runnerPath, 'utf8');
    const runnerSource = source.replace(
      "const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');",
      'const rootDir = process.env.TEST_MK_ROOT;'
    );
    assert.notEqual(runnerSource, source);
    const reportPath = path.join(mkRoot, 'playwright-fixture.json');
    const hasReport = mkReport !== null;
    if (hasReport) writeFileSync(reportPath, mkReport);
    const setupPath = path.join(mkRoot, 'setup-fixture.json');
    if (setupReport !== undefined) writeFileSync(setupPath, setupReport);
    env = {
      ...env,
      TEST_RUNNER_SOURCE: runnerSource,
      TEST_MK_ROOT: mkRoot,
      TEST_MK_REPORT: hasReport ? reportPath : undefined,
      TEST_SETUP_REPORT: setupReport === undefined ? undefined : setupPath,
    };
  }
  let result;
  try {
    result = spawnSync(process.execPath, ['--import', preload, runnerPath, lane], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        TEST_PLATFORM: platform,
        GITHUB_ACTIONS: hosted ? 'true' : undefined,
        CI: ci,
        SKIP_DOCKER_DOCTOR: '1',
        BETTER_AUTH_SECRET: 'fixture-value-for-lane-contract-tests-only',
        ...env,
      },
    });
  } finally {
    if (mkRoot) rmSync(mkRoot, { recursive: true, force: true });
  }
  const invocations = result.stdout
    .split('\n')
    .filter(line => line.startsWith('{'))
    .map(JSON.parse);
  return { ...result, invocations };
}
