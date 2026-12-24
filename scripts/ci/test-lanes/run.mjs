import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkExecution, nodeExecution } from '../db-lanes/execution.mjs';
import { NIGHTLY_BROWSER, NIGHTLY_TOOLS, repoRoot, repositoryLanes } from './membership.mjs';

// A tool's tests read their package, so they run from its directory; the others from the root.
const homes = ['tools/review-evidence-console', 'packages/qa', 'apps/web'];
const homeOf = file => homes.find(home => file.startsWith(`${home}/`)) ?? '.';

async function runTools(files) {
  const loader = createRequire(join(repoRoot, 'packages/database/package.json')).resolve('tsx');
  const report = { complete: files.length > 0, files: [] };
  for (const home of ['.', ...homes]) {
    const selected = files.filter(file => homeOf(file) === home);
    if (!selected.length) continue;
    process.chdir(join(repoRoot, home));
    const result = await nodeExecution(repoRoot, selected, ['--import', loader]);
    report.files.push(...result.files);
    report.complete &&= result.complete;
  }
  const errors = checkExecution(files, report).filter(error => !error.startsWith('skipped'));
  const skipped = report.files.filter(file => file.skipped > 0).map(file => file.file);
  console.log(JSON.stringify({ lane: NIGHTLY_TOOLS, files: report.files.length, skipped, errors }));
  if (errors.length) process.exitCode = 1;
}

function runBrowser(files, extra) {
  const specs = files.map(file => relative('apps/web', file));
  const args = ['--filter', '@interdomestik/web', 'exec', 'playwright', 'test', ...specs];
  args.push('--project=ks-sq', '--project=mk-mk');
  const playwright = more =>
    spawnSync('pnpm', [...args, ...more], { cwd: repoRoot, stdio: 'inherit' }).status ?? 1;
  // A sharded run passes with zero selected tests; the unsharded list fails on an empty selection.
  process.exitCode = playwright(['--list', '--reporter=dot']) || playwright(extra);
}

const [mode, ...extra] = process.argv.slice(2);
const { lanes } = repositoryLanes();
if (mode === 'tools') await runTools(lanes.get(NIGHTLY_TOOLS) ?? []);
else if (mode === 'browser') runBrowser(lanes.get(NIGHTLY_BROWSER) ?? [], extra);
else throw new Error('Expected a lane: tools or browser');
