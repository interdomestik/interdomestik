import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  configuration,
  measure,
  preparePulledEnvironment,
  PUBLIC_KEYS,
  verifyProject,
} from './release-artifact/config.mjs';
import { encode, sha256 } from './release-identity/entry.mjs';

const origin = 'https://staging.interdomestik.com';
const environment = 'staging';
const env = {
  INTERDOMESTIK_DEPLOY_ENV: environment,
  NEXT_PUBLIC_APP_URL: origin,
  NEXT_PUBLIC_SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'public-a',
  NEXT_PUBLIC_PADDLE_CLIENT_TOKEN: 'public-paddle-a',
  SUPABASE_PRODUCTION_PROJECT_REF: 'bcdefghijklmnopqrstu',
};
const bindings = {
  deployEnvironment: environment,
  origin,
  supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
  productionRef: env.SUPABASE_PRODUCTION_PROJECT_REF,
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
  teamId: 'team_a',
  projectId: 'prj_b',
  target: 'preview',
  production: false,
  docker: bindings,
  vercel: bindings,
};

test('configuration approval requires exact fields and the independent canonical digest', () => {
  const digest = sha256(encode(profile));
  assert.ok(encode(configuration(encode(profile), digest, environment)).equals(encode(profile)));
  for (const mutated of [
    { ...profile, version: 2 },
    { ...profile, teamId: 'team_c' },
    { ...profile, projectId: 'prj_d' },
    { ...profile, target: 'production' },
    { ...profile, production: true },
    { ...profile, apiKey: 'synthetic' },
    { ...profile, projectId: 'prj_K6JBzSUkbezRWQk3TeU58bkRkihx' },
  ]) {
    assert.throws(
      () => configuration(encode(mutated), digest, environment),
      /CONFIGURATION_REFUSED/u
    );
  }
});

test('both effective builders refuse key-only changes, wrong defaults and crossed environments', () => {
  for (const builder of ['docker', 'vercel']) {
    assert.deepEqual(measure(profile, builder, env), bindings);
    for (const patch of [
      { NEXT_PUBLIC_SUPABASE_ANON_KEY: 'public-b' },
      { NEXT_PUBLIC_PADDLE_CLIENT_TOKEN: 'public-paddle-b' },
      { NEXT_PUBLIC_SENTRY_DSN: 'https://public@example.invalid/1' },
      { NEXT_PUBLIC_APP_URL: 'https://www.interdomestik.com' },
      { NEXT_PUBLIC_SUPABASE_URL: 'https://bcdefghijklmnopqrstu.supabase.co' },
      { SUPABASE_PRODUCTION_PROJECT_REF: 'cdefghijklmnopqrstuv' },
      { BILLING_TEST_MODE: '1' },
      { NEXT_PUBLIC_BILLING_TEST_MODE: '1' },
      { CSP_NONCE_MODE: 'report' },
      { VERCEL_ENV: 'production' },
      { INTERDOMESTIK_DEPLOY_ENV: 'production' },
    ]) {
      assert.throws(
        () => measure(profile, builder, { ...env, ...patch }),
        /CONFIGURATION_REFUSED/u
      );
    }
  }
});

test('pulled and actual project settings are checked before inheritance; unsafe dotenv keys are discarded', t => {
  const root = mkdtempSync(join(tmpdir(), 'w7-config-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pulled = join(root, 'pulled');
  const project = join(root, 'project.json');
  const source = Object.entries(env)
    .map(([key, value]) => `${key}=${value}\n`)
    .join('');
  writeFileSync(project, JSON.stringify({ orgId: profile.teamId, projectId: profile.projectId }));
  verifyProject(project, profile);
  writeFileSync(project, JSON.stringify({ orgId: 'team_wrong', projectId: profile.projectId }));
  assert.throws(() => verifyProject(project, profile), /CONFIGURATION_REFUSED/u);
  const key = 'NEXT_PUBLIC_SUPABASE_ANON_KEY';
  writeFileSync(pulled, source + `${key}=public-b\n`);
  assert.throws(() => preparePulledEnvironment(pulled, env, profile), /CONFIGURATION_REFUSED/u);
  writeFileSync(pulled, source);
  assert.throws(
    () => preparePulledEnvironment(pulled, { ...env, [key]: 'public-b' }, profile),
    /CONFIGURATION_REFUSED/u
  );
  writeFileSync(
    pulled,
    source + 'SENTRY_ORG=synthetic\nSENTRY_PROJECT=synthetic\nSENTRY_AUTH_TOKEN=synthetic\n'
  );
  preparePulledEnvironment(pulled, env, profile);
  assert.doesNotMatch(readFileSync(pulled, 'utf8'), /SENTRY_(ORG|PROJECT|AUTH_TOKEN)/u);
});

test('pulled dotenv lines: accepted and refused spellings of key, export and separator', t => {
  const root = mkdtempSync(join(tmpdir(), 'w7-dotenv-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pulled = join(root, 'pulled');
  const source = Object.entries(env)
    .map(([key, value]) => `${key}=${value}\n`)
    .join('');
  const rows = [
    ['CSP_NONCE_MODE=off', 'CSP_NONCE_MODE="off"\n'],
    ['export CSP_NONCE_MODE=off', 'CSP_NONCE_MODE="off"\n'],
    ['export \t CSP_NONCE_MODE \t = \t off', 'CSP_NONCE_MODE="off"\n'],
    ['CSP_NONCE_MODE =  "off"', 'CSP_NONCE_MODE="off"\n'],
    ["CSP_NONCE_MODE='off'", 'CSP_NONCE_MODE="off"\n'],
    ['CSP_NONCE_MODE=', null],
    ['CSP_NONCE_MODE=   ', null],
    ['UNLISTED=', ''],
    ['UNLISTED =   ', ''],
    ['UNLISTED = anything', ''],
    ['export UNLISTED', null],
    ['1BAD=off', null],
    ['= off', null],
    ['CSP_NONCE_MODE off', null],
    ['CSP_NONCE_MODE=of f', null],
    ['CSP_NONCE_MODE=off\rUNLISTED=1', null],
    ['CSP_NONCE_MODE=off\nCSP_NONCE_MODE=off', null],
  ];
  for (const [line, expected] of rows) {
    writeFileSync(pulled, source + `${line}\n`);
    const run = () => preparePulledEnvironment(pulled, {}, profile);
    if (expected === null) {
      assert.throws(run, /CONFIGURATION_REFUSED/u, JSON.stringify(line));
    } else {
      run();
      assert.ok(readFileSync(pulled, 'utf8').endsWith(expected), JSON.stringify(line));
    }
  }
});
