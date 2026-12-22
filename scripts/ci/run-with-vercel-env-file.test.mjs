import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const helper = path.join(rootDir, 'scripts/ci/run-with-vercel-env-file.mjs');

function withTempRepo(callback) {
  const repo = mkdtempSync(path.join(tmpdir(), 'vercel-env-helper-'));
  try {
    mkdirSync(path.join(repo, '.vercel'));
    callback(repo);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

function runHelper(cwd, args, env = {}, nodePath = process.execPath) {
  return spawnSync(nodePath, [helper, ...args], {
    cwd,
    env: {
      PATH: process.env.PATH,
      ...env,
    },
    encoding: 'utf8',
  });
}

function writePreviewEnv(repo, body) {
  writeFileSync(path.join(repo, '.vercel/.env.preview.local'), body, 'utf8');
}

function writeProductionEnv(repo, body) {
  writeFileSync(path.join(repo, '.vercel/.env.production.local'), body, 'utf8');
}

function writeFakeNodeBin(repo, includeNpx = true) {
  const binDir = path.join(repo, 'bin');
  mkdirSync(binDir);
  const nodePath = path.join(binDir, 'node');
  copyFileSync(process.execPath, nodePath);
  chmodSync(nodePath, 0o755);
  if (!includeNpx) return nodePath;
  const npxPath = path.join(binDir, 'npx');
  writeFileSync(
    npxPath,
    '#!/bin/sh\nprintf "%s\\n" "$DATABASE_URL" "$DATABASE_URL_RLS"\nprintf "args:%s\\n" "$*"\n',
    'utf8'
  );
  chmodSync(npxPath, 0o755);
  return nodePath;
}

function runWithFakeNpx(repo, args, env = {}) {
  return runHelper(repo, args, env, writeFakeNodeBin(repo));
}

// Vercel 65.7.0, dist/chunks/chunk-QBP6E2YB.js, filesWithoutFsRefs2.
// The replay uses Linux paths and POSIX mode bits as in the hosted runner.
function selectVercelFiles(files, repoRoot, standalone) {
  const symlinkDirs = standalone
    ? Object.entries(files)
        .filter(([, file]) => file.type === 'FileFsRef' && (file.mode & 0o170000) === 0o120000)
        .map(([name]) => `${name}/`)
    : [];
  let filePathMap;
  const selected = {};
  for (const [name, file] of Object.entries(files)) {
    if (file.type === 'FileFsRef' && !standalone) {
      filePathMap ??= {};
      filePathMap[name] = path.posix.relative(repoRoot, file.fsPath);
    } else if (file.type !== 'FileFsRef' || !symlinkDirs.some(prefix => name.startsWith(prefix))) {
      selected[name] = file;
    }
  }
  return { files: selected, filePathMap };
}

test('fails when the pulled Vercel env file is missing', () => {
  withTempRepo(repo => {
    const result = runHelper(repo, ['preview']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Missing Vercel environment file/u);
  });
});

test('fails before build when required database env keys are blank', () => {
  withTempRepo(repo => {
    writePreviewEnv(repo, 'DATABASE_URL="   "\nDATABASE_URL_RLS=""\n');

    const result = runHelper(repo, ['preview']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Missing required Vercel build env keys/u);
  });
});

test('loads pulled database env values over blank inherited values', () => {
  withTempRepo(repo => {
    writePreviewEnv(
      repo,
      'DATABASE_URL="postgresql://example/redacted"\nDATABASE_URL_RLS="postgresql://example/redacted-rls"\n'
    );
    const result = runWithFakeNpx(repo, ['preview'], {
      DATABASE_URL: '   ',
      DATABASE_URL_RLS: '',
    });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /postgresql:\/\/example\/redacted/u);
    assert.match(result.stdout, /postgresql:\/\/example\/redacted-rls/u);
    assert.match(result.stdout, /args:--yes vercel@latest build/u);
  });
});

test('keeps non-empty inherited database env values', () => {
  withTempRepo(repo => {
    writePreviewEnv(
      repo,
      'DATABASE_URL="postgresql://example/vercel"\nDATABASE_URL_RLS="postgresql://example/vercel-rls"\n'
    );
    const result = runWithFakeNpx(repo, ['preview'], {
      DATABASE_URL: 'postgresql://example/github',
      DATABASE_URL_RLS: 'postgresql://example/github-rls',
    });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /postgresql:\/\/example\/github/u);
    assert.doesNotMatch(result.stdout, /postgresql:\/\/example\/vercel/u);
  });
});

test('runs production builds with the Vercel production flag', () => {
  withTempRepo(repo => {
    writeProductionEnv(
      repo,
      'DATABASE_URL="postgresql://example/prod"\nDATABASE_URL_RLS="postgresql://example/prod-rls"\n'
    );
    const result = runWithFakeNpx(repo, ['production', '--prod']);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /args:--yes vercel@latest build --prod/u);
  });
});

test('reports a clean failure when the Vercel build command cannot start', () => {
  withTempRepo(repo => {
    writePreviewEnv(
      repo,
      'DATABASE_URL="postgresql://example/redacted"\nDATABASE_URL_RLS="postgresql://example/redacted-rls"\n'
    );

    const result = runHelper(repo, ['preview'], {}, writeFakeNodeBin(repo, false));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Failed to run Vercel build command/u);
  });
});

test('rejects invalid Vercel target arguments', () => {
  withTempRepo(repo => {
    for (const [args, message] of [
      [['../preview'], /target must be preview or production/u],
      [['preview', '--prod'], /Only production builds may pass --prod/u],
    ]) {
      const result = runHelper(repo, args);
      assert.equal(result.status, 2);
      assert.match(result.stderr, message);
    }
  });
});

async function checkReleasePreparation(production) {
  const { encode, sha256 } = await import('./release-identity/entry.mjs');
  const { PUBLIC_KEYS, ORIGINS } = await import('./release-artifact/config.mjs');
  const environment = production ? 'production' : 'staging';
  const target = production ? 'production' : 'preview';
  const buildArgs = production ? [target, '--prod'] : [target];
  const writeEnv = production ? writeProductionEnv : writePreviewEnv;
  withTempRepo(repo => {
    const keys = {
      NEXT_PUBLIC_SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'public-a',
      SUPABASE_PRODUCTION_PROJECT_REF: production ? 'abcdefghijklmnopqrst' : 'bcdefghijklmnopqrstu',
      INTERDOMESTIK_DEPLOY_ENV: environment,
      NEXT_PUBLIC_APP_URL: ORIGINS[environment],
    };
    const bindings = {
      deployEnvironment: environment,
      origin: keys.NEXT_PUBLIC_APP_URL,
      supabaseUrl: keys.NEXT_PUBLIC_SUPABASE_URL,
      productionRef: keys.SUPABASE_PRODUCTION_PROJECT_REF,
      billingTestMode: '0',
      publicBillingTestMode: '0',
      cspMode: 'off',
      publicKeyFingerprints: Object.fromEntries(
        PUBLIC_KEYS.map(key => [key, keys[key] ? sha256(keys[key]) : null])
      ),
    };
    const profile = {
      version: 1,
      environment,
      origin: bindings.origin,
      teamId: 'team_a',
      projectId: 'prj_b',
      target,
      production,
      docker: bindings,
      vercel: bindings,
    };
    const sentry = { SENTRY_ORG: 'canary', SENTRY_PROJECT: 'canary', SENTRY_AUTH_TOKEN: 'canary' };
    const env = {
      ...keys,
      ...sentry,
      RELEASE_PREPARATION_BUILD: 'vercel',
      RELEASE_ENVIRONMENT: environment,
      RELEASE_CONFIG: encode(profile).toString(),
      RELEASE_CONFIG_SHA256: sha256(encode(profile)),
      VERCEL_ORG_ID: 'team_a',
      VERCEL_PROJECT_ID: 'prj_b',
    };
    const nodePath = writeFakeNodeBin(repo);
    writeFileSync(
      path.join(repo, 'bin/npx'),
      `#!/bin/sh
set -eu
test -z "${'$'}{SENTRY_ORG+x}${'$'}{SENTRY_PROJECT+x}${'$'}{SENTRY_AUTH_TOKEN+x}"
if grep -E 'SENTRY_(ORG|PROJECT|AUTH_TOKEN)' .vercel/.env.${target}.local; then exit 1; fi
test "$NEXT_PUBLIC_SUPABASE_ANON_KEY" = public-a
printf '%s\n' verified-child
printf 'arg:%s\n' "$@"
`
    );
    writeFileSync(
      path.join(repo, '.vercel/project.json'),
      '{"orgId":"team_a","projectId":"prj_b"}'
    );
    const dotenv = values =>
      Object.entries(values)
        .map(([key, value]) => `${key}="${value}"\n`)
        .join('');
    for (const patch of [
      { NEXT_PUBLIC_SUPABASE_URL: 'https://cdefghijklmnopqrstuv.supabase.co' },
      { NEXT_PUBLIC_SUPABASE_ANON_KEY: 'public-b' },
    ]) {
      writeEnv(repo, dotenv({ ...keys, ...sentry, ...patch }));
      const refused = runHelper(repo, buildArgs, env, nodePath);
      assert.equal(refused.status, 1);
      assert.doesNotMatch(refused.stdout, /verified-child/u);
      assert.match(refused.stderr, /CONFIGURATION_REFUSED/u);
    }
    writeEnv(repo, dotenv({ ...keys, ...sentry }));
    const output = runHelper(repo, buildArgs, env, nodePath);
    assert.equal(output.status, 0, output.stderr);
    assert.match(output.stdout, /verified-child/u);
    const args = output.stdout.split('\n').filter(line => line.startsWith('arg:'));
    const names = [
      'apps/web/.next/server/app/api/health/route.js',
      'apps/web/.next/server/chunks/42.js',
    ];
    const files = Object.fromEntries(
      names.map(name => [
        name,
        { type: 'FileFsRef', mode: 0o100644, fsPath: path.posix.join('/work/vercel', name) },
      ])
    );
    const defaults = selectVercelFiles(files, '/work/vercel', false);
    assert.deepEqual(defaults.files, {});
    assert.deepEqual(Object.keys(defaults.filePathMap), names);
    const packaged = selectVercelFiles(files, '/work/vercel', args.includes('arg:--standalone'));
    assert.deepEqual(Object.keys(packaged.files), names);
    assert.equal(packaged.filePathMap, undefined);
    assert.deepEqual(args, [
      'arg:--yes',
      'arg:vercel@latest',
      'arg:build',
      ...(production ? ['arg:--prod'] : []),
      'arg:--standalone',
    ]);
  });
}

test('real preparation launcher binds pulled public keys and removes Sentry upload inputs', () =>
  checkReleasePreparation(false));
test('production release preparation builds standalone with --prod and filtered inputs', () =>
  checkReleasePreparation(true));

test('repeat flag alone never admits a build or a production target', () => {
  const env = {
    INTERDOMESTIK_STAGING_PREVIEW_REPEAT: 'true',
    CD_TARGET: 'staging',
    VERCEL_PROJECT_ID: 'prj_K6JBzSUkbezRWQk3TeU58bkRkihx',
  };
  withTempRepo(repo => {
    for (const args of [['preview'], ['production', '--prod']]) {
      const result = runHelper(repo, args, env);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /staging-preview-build-refused/u);
    }
  });
});
