import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { resolveGateCommand } from './z620-gate-command-lib.mjs';

const root = resolve(import.meta.dirname, '../..');
const read = file => readFileSync(join(root, file), 'utf8');
const web = JSON.parse(read('apps/web/package.json')).scripts;
const inherited = '--max-old-space-size=4096';
const required = '--max-old-space-size=6144';

function heapLimit(flags, nodeOptions = '') {
  const probe = 'require("node:v8").getHeapStatistics().heap_size_limit';
  return Number(
    execFileSync(process.execPath, [...flags, '-p', probe], {
      env: { NODE_OPTIONS: nodeOptions },
      encoding: 'utf8',
    })
  );
}

function compilerFlag(command) {
  const steps = command.split(' && ');
  const [node, flag, ...args] = steps[2].split(' ');
  assert.equal(node, 'node');
  assert.deepEqual(args, ['./node_modules/next/dist/bin/next', 'build', '--webpack']);
  assert.deepEqual(steps.slice(3), ['pnpm run stamp:standalone']);
  assert.equal(flag, required, 'wrong Next old-space limit');
  return flag;
}

test('both web builds give Next 6144 MiB old space even under the hosted 4096 MiB default', () => {
  assert.equal(web.build, 'pnpm run build:ci && pnpm check:size');
  const flag = compilerFlag(web['build:ci']);
  // V8's total includes young space. Compare with a clean 6144 run on the same runtime.
  const expected = heapLimit([required]);
  assert.ok(heapLimit([], inherited) < expected);
  assert.equal(heapLimit([flag], inherited), expected);
});

function assertInProcessWebpack(config) {
  // next/dist/build/index.js defaults to a worker without a hook. An explicit true wins
  // even with the hook, moving compilation back under the inherited 4096 MiB limit.
  assert.equal(typeof config.webpack, 'function', 'missing custom webpack hook');
  assert.ok(!config.experimental.webpackBuildWorker, 'webpack build worker enabled');
}

test('the production webpack compiler stays in the Next CLI process', async t => {
  const webDir = join(root, 'apps/web');
  const requireWeb = createRequire(join(webDir, 'package.json'));
  const previousCwd = process.cwd();
  const previousEnv = process.env;
  t.after(() => {
    process.chdir(previousCwd);
    process.env = previousEnv;
  });
  process.chdir(webDir);
  process.env = { CI: 'true', NODE_ENV: 'production', NODE_OPTIONS: inherited };
  process.env.INTERDOMESTIK_BUILT_PILOT_ENV = execFileSync(
    process.execPath,
    ['scripts/check-pilot-build-env.mjs'],
    { encoding: 'utf8' }
  );

  const { PHASE_PRODUCTION_BUILD } = requireWeb('next/constants');
  const { Bundler } = requireWeb('next/dist/lib/bundler');
  const loadConfig = requireWeb('next/dist/server/config').default;
  const config = await loadConfig(PHASE_PRODUCTION_BUILD, webDir, { bundler: Bundler.Webpack });
  assert.equal(config.configFile, join(webDir, 'next.config.mjs'));
  assertInProcessWebpack(config);

  const experimental = { ...config.experimental, webpackBuildWorker: true };
  assert.throws(
    () => assertInProcessWebpack({ ...config, experimental }),
    /webpack build worker enabled/u
  );
  assert.throws(
    () => assertInProcessWebpack({ ...config, webpack: undefined }),
    /missing custom webpack hook/u
  );
});

test('hosted and local build callers use the web package directly or via Turbo and the gatekeeper', () => {
  const ci = 'pnpm --filter @interdomestik/web run build:ci';
  const build = 'pnpm --filter @interdomestik/web build';
  const callers = {
    '.github/workflows/pilot-gate.yml': ci,
    '.github/workflows/release-candidate.yml': ci,
    '.github/workflows/e2e-nightly.yml': ci,
    '.github/workflows/od17-preview-canary.yml': 'pnpm build',
    '.github/workflows/ci.yml': 'run: pnpm e2e:gate',
    '.github/workflows/e2e-pr.yml': 'run: node scripts/run-e2e-lane.mjs "$E2E_LANE"',
    'scripts/setup-mcp.sh': 'pnpm build',
    'scripts/start-10x-task.sh': 'pnpm build',
    'scripts/run-e2e-lane.mjs': "run('bash', ['scripts/m4-gatekeeper.sh']",
    'scripts/m4-gatekeeper.sh': build,
    'scripts/e2e-gate.sh': build,
    'scripts/e2e-webserver.sh': ci,
    'scripts/ci-local-parity.sh': ci,
    'scripts/ci/z620-pilot-run.mjs': "['--filter', '@interdomestik/web', 'run', 'build:ci']",
    'packages/qa/src/tools/test-configs.ts': ci,
    'test-production-readiness.sh': build,
    'apps/web/Dockerfile': build,
  };
  for (const [file, command] of Object.entries(callers)) {
    const lines = read(file)
      .split('\n')
      .map(line => line.trim());
    const callsBuild = lines.some(
      line => !/^(?:#|echo |printf )/u.test(line) && line.includes(command)
    );
    assert.ok(callsBuild, `${file} must call ${command}`);
  }
  assert.deepEqual(resolveGateCommand('web-build').args, [
    '--filter',
    '@interdomestik/web',
    'build',
  ]);
  const scripts = JSON.parse(read('package.json')).scripts;
  assert.equal(scripts.build, 'node scripts/ci/run-turbo.mjs build');
  assert.equal(scripts['e2e:gate'], 'node scripts/run-e2e-lane.mjs gate');
  for (const gate of ['e2e:gate', 'e2e:gate:pr']) {
    assert.match(web[gate], /pnpm run build:ci &&/u);
  }
});

function assertNoDirectBuild(source, file) {
  const commands = source.split('\n').filter(line => !/^\s*(?:#|\/\/)/u.test(line));
  const direct = /(?<!\.)\bnext(?:\.js|Bin)?['"]?[,\s]+['"]?build\b/u;
  assert.ok(!direct.test(commands.join('\n')), `${file} bypasses the shared Next heap`);
}

test('new workflows and scripts cannot launch a separate Next build', () => {
  const patterns = [
    '.github/{workflows,actions}/**/*.{yml,yaml,sh,js,mjs,cjs}',
    '.forgejo/workflows/*.{yml,yaml}',
    '{scripts,apps/web/scripts,packages/qa/src/tools}/**/*.{sh,mjs,cjs,js,ts}',
    '*.sh',
    'package.json',
    'apps/web/Dockerfile',
  ];
  // The CSP probe compiles its own temporary fixture app, never apps/web.
  const exclude = ['**/*.test.*', '**/fixtures/**', 'scripts/security/next-csp-nonce-triage.mjs'];
  for (const file of globSync(patterns, { cwd: root, exclude })) {
    assertNoDirectBuild(read(file), file);
  }
  for (const [name, command] of Object.entries(web)) {
    if (name !== 'build:ci') assertNoDirectBuild(command, name);
  }
});

test('a caller with its own lower compiler cap fails even alongside a valid build', () => {
  const lower = web['build:ci'].replace(required, inherited);
  assert.throws(() => compilerFlag(lower), /wrong Next old-space limit/u);
  const bypass = 'node --max-old-space-size=4096 ./node_modules/next/dist/bin/next build --webpack';
  assert.throws(
    () => assertNoDirectBuild(`pnpm build\n${bypass}`, 'workflow'),
    /bypasses the shared Next heap/u
  );
});
