import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';
import ts from 'typescript';
import { buildScopeReceipt, classifyScope } from './cd-nondeploy-guard.mjs';
import {
  finishBuildStamp,
  makeBuildId,
  releaseStamp,
  STAMP_PREFIX,
} from './release-artifact/build.mjs';
import { measure, ORIGINS, PUBLIC_KEYS, targetOf } from './release-artifact/config.mjs';
import {
  checkedSha,
  preparationDispatch,
  REF,
  REPOSITORY,
  WORKFLOW,
} from './release-artifact/dispatch.mjs';
import { encode, sha256 } from './release-identity/entry.mjs';
import { inspectPackagedHealth } from './release-artifact/inspect-build.mjs';

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const stampPath = 'apps/web/src/features/health/release-stamp.ts';
const sha = 'a'.repeat(40);

function fixture(environment, commitSha = sha) {
  const origin = ORIGINS[environment];
  const production = 'bcdefghijklmnopqrstu';
  const env = {
    INTERDOMESTIK_DEPLOY_ENV: environment,
    NEXT_PUBLIC_APP_URL: origin,
    NEXT_PUBLIC_SUPABASE_URL: `https://${environment === 'production' ? production : 'abcdefghijklmnopqrst'}.supabase.co`,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'synthetic-public-key',
    SUPABASE_PRODUCTION_PROJECT_REF: production,
  };
  const measured = {
    deployEnvironment: environment,
    origin,
    supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
    productionRef: production,
    billingTestMode: '0',
    publicBillingTestMode: '0',
    cspMode: 'off',
    publicKeyFingerprints: Object.fromEntries(
      PUBLIC_KEYS.map(key => [key, env[key] ? sha256(env[key]) : null])
    ),
  };
  const profile = {
    version: 1,
    environment,
    origin,
    target: targetOf(environment),
    production: environment === 'production',
    teamId: 'team_a',
    projectId: 'prj_b',
    docker: measured,
    vercel: measured,
  };
  const receipt = { environment, runId: 42, runAttempt: 1, sha: commitSha };
  const buildId = makeBuildId(receipt);
  const stamp = releaseStamp(receipt, sha256(encode(profile)), buildId);
  return { receipt, profile, stamp, env, measured };
}

test('each fresh preparation gets a new build ID and the two measured stamps are byte identical', t => {
  const { receipt, profile, stamp, env } = fixture('staging');
  assert.notEqual(makeBuildId(receipt), stamp.buildId);
  const root = mkdtempSync(join(tmpdir(), 'release-build-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const paths = [];
  for (const builder of ['docker', 'vercel']) {
    const tree = join(root, builder);
    const target = join(tree, stampPath);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, read(stampPath));
    writeFileSync(join(tree, '.release-preparation.json'), encode({ stamp, profile }));
    const provider =
      builder === 'vercel' ? { VERCEL_ENV: 'preview', VERCEL_TARGET_ENV: 'preview' } : {};
    const settings = { ...env, ...provider, RELEASE_PREPARATION_BUILD: builder };
    assert.throws(
      () => finishBuildStamp(tree, { ...settings, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'changed' }),
      /CONFIGURATION_REFUSED/u
    );
    finishBuildStamp(tree, settings);
    paths.push(target);
  }
  assert.equal(readFileSync(paths[0], 'utf8'), readFileSync(paths[1], 'utf8'));
});

test('Docker preparation accepts canonical staging and apex origins and refuses crossed or www origins', () => {
  for (const environment of ['staging', 'production']) {
    const { profile, measured, env } = fixture(environment);
    assert.deepEqual(measure(profile, 'docker', env), measured);
    for (const origin of [
      'https://www.interdomestik.com',
      'https://candidate.vercel.app',
      ORIGINS[environment === 'staging' ? 'production' : 'staging'],
    ]) {
      assert.throws(
        () => measure(profile, 'docker', { ...env, NEXT_PUBLIC_APP_URL: origin }),
        /CONFIGURATION_REFUSED/u
      );
    }
  }
});

function substitute(source, expression, replacement) {
  const parts = source.split(expression);
  assert.equal(parts.length, 2, expression);
  return parts.join(replacement);
}

test('packaged health route must return the compiled stamp after comparing its effective origin', async t => {
  const { stamp, measured, profile, receipt } = fixture('staging', checkedSha());
  const root = mkdtempSync(join(tmpdir(), 'release-inspect-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const route = join(root, 'server/app/api/health/route.js');
  const chunk = join(root, 'server/chunks/42.js');
  mkdirSync(dirname(route), { recursive: true });
  mkdirSync(dirname(chunk), { recursive: true });
  writeFileSync(route, 'module.exports=r.X(0,[42],()=>r(42));');
  writeFileSync(join(root, 'server/webpack-runtime.js'), '// runtime\n');
  writeFileSync(join(root, '.build-stamp.json'), encode(stamp));
  const compile = (identity, origin = stamp.origin, transform = source => source) => {
    const value = encode({ stamp: identity, measured }).toString('base64url');
    const stamped = substitute(
      read(stampPath),
      'const compiled: string | null = (() => null)();',
      `const compiled: string | null = "${STAMP_PREFIX}${value}";`
    );
    const inlined = substitute(stamped, 'process.env.NEXT_PUBLIC_APP_URL', JSON.stringify(origin));
    return ts.transpileModule(transform(inlined), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
  };
  const emit = source => writeFileSync(chunk, source);
  let loaded = 0;
  const readCompiled = source => {
    loaded += 1;
    const file = join(root, `compiled-${loaded}.cjs`);
    writeFileSync(file, source);
    return createRequire(file)(file).readReleaseStamp();
  };
  const approved = compile(stamp);
  const requireWeb = createRequire(new URL('../../apps/web/package.json', import.meta.url));
  const { loadBindings, minify } = requireWeb('next/dist/build/swc');
  await loadBindings();
  emit(approved);
  assert.doesNotThrow(() => inspectPackagedHealth(root, stamp, measured));
  for (const diff of [
    { commitSha: 'b'.repeat(40) },
    { buildId: 'unrelated' },
    { origin: 'https://unrelated.test' },
  ]) {
    emit(compile({ ...stamp, ...diff }));
    assert.throws(() => inspectPackagedHealth(root, stamp, measured), /OUTPUT_IDENTITY_REFUSED/u);
  }
  const wrongSha = 'b'.repeat(40);
  const wrongReturn = compile(stamp, stamp.origin, source =>
    substitute(
      source,
      'return release.stamp;',
      `return {...release.stamp,commitSha:"${wrongSha}"};`
    )
  );
  const wrongOrigin =
    compile(stamp, 'https://wrong.test') +
    `\nObject.defineProperty(exports, 'other', { value: "${stamp.origin}" });`;
  const wrongWrapper = compile(
    stamp,
    stamp.origin,
    source =>
      substitute(source, 'export function readReleaseStamp()', 'function parseStamp()') +
      `\nexport function readReleaseStamp() {
      const stamp = parseStamp();
      return stamp ? { ...stamp, commitSha: "${wrongSha}" } : null;
    }`
  );
  assert.equal(readCompiled(wrongReturn).commitSha, wrongSha);
  assert.throws(() => readCompiled(wrongOrigin), /Compiled release origin mismatch/u);
  for (const [scenario, source] of [
    ['approved stamp with a different returned commit', wrongReturn],
    ['wrong compared origin with an unrelated approved literal', wrongOrigin],
    ['wrapper substitutes the commit after calling the approved reader', wrongWrapper],
  ]) {
    await t.test(scenario, async () => {
      for (const compiled of [
        source,
        (await minify(source, { mangle: true, compress: true })).code,
      ]) {
        emit(compiled);
        assert.throws(
          () => inspectPackagedHealth(root, stamp, measured),
          /OUTPUT_IDENTITY_REFUSED/u
        );
      }
    });
  }
  const optimized = (await minify(approved, { mangle: true, compress: true })).code;
  emit(optimized);
  assert.equal(readCompiled(optimized).commitSha, stamp.commitSha);
  assert.doesNotThrow(() => inspectPackagedHealth(root, stamp, measured));
  const bundle = source => `exports.modules = { 237(module, exports, webpack) {
    const commonJs = {};
    (function(exports) { ${source}\n })(commonJs);
    webpack.d(exports, { j: () => commonJs.readReleaseStamp });
  } };`;
  emit(bundle(optimized));
  assert.doesNotThrow(() => inspectPackagedHealth(root, stamp, measured));
  emit(bundle((await minify(wrongWrapper, { mangle: true, compress: true })).code));
  assert.throws(() => inspectPackagedHealth(root, stamp, measured), /OUTPUT_IDENTITY_REFUSED/u);

  await t.test(
    'workflow inspector CLI accepts the scoped build and rejects the compiled wrapper',
    () => {
      const env = {
        GITHUB_EVENT_NAME: 'workflow_dispatch',
        GITHUB_SERVER_URL: 'https://github.com',
        GITHUB_REPOSITORY: REPOSITORY,
        GITHUB_WORKFLOW_REF: `${REPOSITORY}/${WORKFLOW}@${REF}`,
        GITHUB_WORKFLOW_SHA: receipt.sha,
        GITHUB_REF: REF,
        GITHUB_SHA: receipt.sha,
        GITHUB_RUN_ID: String(receipt.runId),
        GITHUB_RUN_ATTEMPT: '1',
        CD_TARGET: 'prepare-staging',
        CD_PREPARATION_SHA: receipt.sha,
        RELEASE_ENVIRONMENT: 'staging',
        RELEASE_CONFIG: encode(profile).toString('utf8'),
        RELEASE_CONFIG_SHA256: stamp.configSha256,
      };
      const identity = {
        ...receipt,
        eventName: 'workflow_dispatch',
        ref: REF,
        before: receipt.sha,
        after: receipt.sha,
      };
      const decision = classifyScope({
        ...identity,
        preparation: preparationDispatch(env, receipt.sha),
      });
      const raw = JSON.stringify(
        buildScopeReceipt({ ...identity, decision, manifestSha256: null })
      );
      const args = ['scripts/ci/release-artifact/inspect-build.mjs', 'docker', root, stamp.buildId];
      const inspect = () =>
        spawnSync(process.execPath, args, {
          encoding: 'utf8',
          env: { ...env, RELEASE_SCOPE_RECEIPT: raw, RELEASE_SCOPE_SHA256: sha256(`${raw}\n`) },
        });
      const register = source =>
        `${bundle(source)}\nconst r = require('../../../webpack-runtime.js'); r.C(exports); module.exports = r.X(0, [], () => r(237));`;
      writeFileSync(route, register(optimized));
      const accepted = inspect();
      assert.equal(accepted.status, 0, accepted.stderr);
      writeFileSync(route, register(wrongWrapper));
      const refused = inspect();
      assert.equal(refused.status, 1, refused.stderr);
      assert.equal(refused.stderr.trim(), 'OUTPUT_IDENTITY_REFUSED');
    }
  );
  emit(approved);
  writeFileSync(route, 'module.exports = {};');
  assert.throws(() => inspectPackagedHealth(root, stamp, measured), /OUTPUT_IDENTITY_REFUSED/u);
});

test('existing production caller still drops the historical www Docker argument and preserves the ida fallback', t => {
  const caller = yaml
    .load(read('.github/workflows/cd.yml'))
    .jobs['build-production'].steps.find(step => step.id === 'build');
  const action = yaml.load(read('.github/actions/build-attested-image/action.yml'));
  const builder = action.runs.steps.find(step => step.id === 'build');
  assert.equal(caller.with['app-url'], 'https://www.interdomestik.com');
  assert.match(builder.with['build-args'], /NEXT_PUBLIC_APP_URL=\$\{\{ inputs\.app-url \}\}/u);
  const dockerfile = read('apps/web/Dockerfile');
  assert.doesNotMatch(dockerfile, /^ARG NEXT_PUBLIC_APP_URL\b/mu);
  const root = mkdtempSync(join(tmpdir(), 'docker-production-caller-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const command = dockerfile.match(/^RUN (export DATABASE_URL=[\s\S]+?)\n\n/mu)[1];
  const module = new URL('../../apps/web/src/lib/auth/utils.ts', import.meta.url).pathname;
  const client = `const tsx=require('tsx/cjs/api'); console.log(tsx.require(${JSON.stringify(module)}, __filename).getAuthBaseURL());`;
  const shell = `pnpm() { "${process.execPath}" -e '${client.replaceAll("'", "'\\''")}'; };\n${command}`;
  const result = spawnSync('/bin/sh', ['-c', shell], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      RELEASE_PREPARATION: '0',
      INTERDOMESTIK_DEPLOY_ENV: caller.with['deploy-env'],
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'https://ida.interdomestik.com');
});
