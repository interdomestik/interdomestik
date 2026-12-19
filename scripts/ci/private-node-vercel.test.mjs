import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PREVIEW_PROJECT_ID } from './run-with-vercel-env-file.mjs';

const setup = fileURLToPath(new URL('./setup-private-node-cache.mjs', import.meta.url));
const build = fileURLToPath(new URL('./run-with-vercel-env-file.mjs', import.meta.url));

function fixture(t) {
  const temp = fs.realpathSync(fs.mkdtempSync(join(os.tmpdir(), 'private-vercel-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const release = `node-${process.version}-linux-${process.arch}`;
  const root = join(temp, release);
  const npm = join(root, 'lib/node_modules/npm');
  for (const dir of ['bin', 'lib', 'node_modules/example']) {
    fs.mkdirSync(join(npm, dir), { recursive: true });
  }
  fs.mkdirSync(join(root, 'bin'));
  // Keep the tarball tiny. Provision checks --version, then the build uses a real Node copy.
  fs.writeFileSync(join(root, 'bin/node'), `#!/bin/sh\necho ${process.version}\n`);
  fs.symlinkSync('../lib/node_modules/npm/bin/npx-cli.js', join(root, 'bin/npx'));
  fs.writeFileSync(join(npm, 'package.json'), '{"name":"npm"}');
  fs.writeFileSync(join(npm, 'bin/npm-cli.js'), "console.log('private npm')");
  fs.writeFileSync(join(npm, 'bin/npx-cli.js'), "require('../lib/cli.js')");
  fs.writeFileSync(join(npm, 'lib/cli.js'), "require('example')");
  fs.writeFileSync(
    join(npm, 'node_modules/example/index.js'),
    'console.log(JSON.stringify([process.execPath, ...process.argv.slice(2)]))'
  );
  fs.writeFileSync(join(root, 'bin/unrelated'), 'unrelated');
  return { temp, release, npm };
}

function provision({ temp, release }) {
  const archive = join(temp, 'fixture.tar.xz');
  const pack = spawnSync('/usr/bin/tar', ['-cJf', archive, '-C', temp, release]);
  assert.equal(pack.status, 0, pack.stderr.toString());
  const output = join(temp, 'output');
  fs.writeFileSync(output, '');
  const stub = join(temp, 'offline.mjs');
  fs.writeFileSync(
    stub,
    `
    import cp from 'node:child_process';
    import { createHash } from 'node:crypto';
    import { readFileSync } from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const spawn = cp.spawnSync;
    cp.spawnSync = (file, args, options) => {
      if (file !== '/usr/bin/curl') return spawn(file, args, options);
      const bytes = readFileSync('fixture.tar.xz');
      const hash = createHash('sha256').update(bytes).digest('hex');
      const manifest = Buffer.from(hash + '  ${release}.tar.xz\\n');
      return { status: 0, stderr: Buffer.from('200'),
        stdout: args.at(-1).endsWith('SHASUMS256.txt') ? manifest : bytes };
    };
    syncBuiltinESMExports();
  `
  );
  const run = (args, extra) =>
    spawnSync(process.execPath, args, {
      cwd: temp,
      encoding: 'utf8',
      env: {
        RUNNER_ENVIRONMENT: 'github-hosted',
        RUNNER_TEMP: temp,
        GITHUB_OUTPUT: output,
        GITHUB_PATH: output,
        ...extra,
      },
    });
  const prepare = run([setup, 'prepare']);
  assert.equal(prepare.status, 0, prepare.stderr);
  // The cache directory is located by its exact name under the fixture's temp directory (never
  // taken from the output file into a command); the file must agree with what was found.
  const caches = fs
    .readdirSync(temp)
    .filter(name => /^interdomestik-node-[A-Za-z0-9]+$/u.test(name));
  assert.equal(caches.length, 1);
  const cache = join(temp, caches[0]);
  assert.equal(fs.readFileSync(output, 'utf8').split('\n')[0], `path=${cache}`);
  const result = run(['--import', stub, setup, 'provision'], { PRIVATE_NODE_CACHE: cache });
  return { cache, result };
}

test('private Node provisioning supplies the real protected Preview build entry point', t => {
  const files = fixture(t);
  const { temp } = files;
  const { cache, result } = provision(files);
  assert.equal(result.status, 0, result.stderr);
  const node = join(cache, 'bin/node');
  fs.copyFileSync(process.execPath, node);
  fs.writeFileSync(join(temp, 'npx'), '#!/bin/sh\nexit 91\n', { mode: 0o755 });
  fs.mkdirSync(join(temp, '.vercel'));
  fs.writeFileSync(
    join(temp, '.vercel/project.json'),
    JSON.stringify({ projectId: PREVIEW_PROJECT_ID, orgId: 'team_fixture' })
  );
  const ref = 'a'.repeat(20);
  const prod = 'b'.repeat(20);
  fs.writeFileSync(
    join(temp, '.vercel/.env.preview.local'),
    [
      `NEXT_PUBLIC_SUPABASE_URL=https://${ref}.supabase.co`,
      `SUPABASE_PRODUCTION_PROJECT_REF=${prod}`,
      `DATABASE_URL=postgres://postgres:synthetic@db.${ref}.supabase.co/postgres`,
      `DATABASE_URL_RLS=postgres://interdomestik_runtime_rls:synthetic@db.${ref}.supabase.co/postgres`,
    ].join('\n')
  );
  const run = spawnSync(node, [build, 'preview'], {
    cwd: temp,
    encoding: 'utf8',
    env: {
      PATH: temp,
      INTERDOMESTIK_STAGING_PREVIEW_BOOTSTRAP: 'true',
      VERCEL_PROJECT_ID: PREVIEW_PROJECT_ID,
      VERCEL_ORG_ID: 'team_fixture',
      STAGING_PREVIEW_BOOTSTRAP_SUPABASE_REF: ref,
      SUPABASE_PRODUCTION_PROJECT_REF: prod,
    },
  });
  assert.match(run.stdout, /Loaded 3 Vercel env keys/u);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout.trim().split('\n').at(-1)), [
    node,
    '--yes',
    'vercel@latest',
    'build',
  ]);
  assert.deepEqual(new Set(fs.readdirSync(join(cache, 'bin'))), new Set(['node', 'npm', 'npx']));
  assert.ok(fs.lstatSync(join(cache, 'bin/npx')).isFile());
  assert.ok(fs.lstatSync(join(cache, 'lib/node_modules/npm/bin/npx-cli.js')).isFile());
  const npm = spawnSync(join(cache, 'bin/npm'), ['--version'], {
    encoding: 'utf8',
    env: { PATH: temp },
  });
  assert.equal(npm.status, 0, npm.stderr);
  assert.equal(npm.stdout.trim(), 'private npm');
});

test('private Node provisioning refuses missing npm entry points and linked dependencies', t => {
  for (const member of ['bin/npx-cli.js', 'node_modules/example/index.js']) {
    const files = fixture(t);
    const file = join(files.npm, member);
    fs.unlinkSync(file);
    if (member.startsWith('node_modules/')) fs.symlinkSync('/usr/bin/true', file);
    const { cache, result } = provision(files);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /npm archive/u);
    assert.equal(fs.existsSync(join(cache, 'bin/npx')), false);
  }
});
