import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// One entry door (owner, 2026-12-19). These tests load the real Playwright config through the real
// CLI (`playwright test --list`, which starts no server) and read the resolved configuration.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const webDir = path.join(root, 'apps/web');
const cli = path.join(webDir, 'node_modules/@playwright/test/cli.js');
const PORT = '3417';
const DOOR = `interdomestik.localhost:${PORT}`;
const DOOR_ORIGIN = `http://${DOOR}`;

function listConfig(extraEnv = {}) {
  const env = { ...process.env, PW_PORT: PORT, PW_FRONT_DOOR: '1', CI: '', ...extraEnv };
  for (const key of [
    'IDA_HOST',
    'NEUTRAL_DOOR_HOST',
    'PW_FAST_GATES',
    'PW_EVIDENCE_LANE',
    'PW_EXTERNAL_SERVER',
    'PW_REUSE_SERVER',
  ]) {
    if (!Object.hasOwn(extraEnv, key)) delete env[key];
  }
  return spawnSync(
    process.execPath,
    [cli, 'test', '--list', '--reporter=json', 'e2e/gate/legacy-door-redirect.spec.ts'],
    { cwd: webDir, env, encoding: 'utf8', timeout: 120_000 }
  );
}

// Every host-like token of every env value: split on any non-host character (so JSON, spaces,
// semicolons, --flag=, query strings and schemes all separate), lowercase, drop a trailing dot.
function hostTokens(values) {
  return values
    .flatMap(value => String(value).split(/[^a-z0-9.-]+/iu))
    .map(token => {
      let host = token.toLowerCase();
      while (host.endsWith('.')) host = host.slice(0, -1);
      return host;
    })
    .filter(Boolean);
}

// Retired or per-country door hosts: first label ida/ks/mk/al/pilot on a local or product host.
const FORBIDDEN_DOOR_TOKEN =
  /^(?:ida|ks|mk|al|pilot)\.(?:[a-z0-9-]+\.)*(?:localhost|nip\.io|interdomestik\.com)(?:\.[a-z0-9.-]+)?$/u;

function forbiddenDoorHosts(values) {
  return hostTokens(values).filter(token => FORBIDDEN_DOOR_TOKEN.test(token));
}

function parseReport(stdout) {
  return JSON.parse(stdout.slice(stdout.indexOf('{')));
}

test('the loaded Playwright config serves only the one local door', () => {
  const result = listConfig();
  assert.equal(result.status, 0, result.stderr);
  const { config } = parseReport(result.stdout);
  const serverEnv = config.webServer.env;

  assert.equal(serverEnv.NEUTRAL_DOOR_HOST, DOOR);
  assert.equal(serverEnv.BETTER_AUTH_TRUSTED_ORIGINS, DOOR_ORIGIN);
  assert.equal(serverEnv.BETTER_AUTH_URL, DOOR_ORIGIN);
  assert.equal(serverEnv.NEXT_PUBLIC_APP_URL, DOOR_ORIGIN);
  assert.equal(Object.hasOwn(serverEnv, 'IDA_HOST'), false);
  const tokens = hostTokens(Object.values(serverEnv));
  assert.ok(tokens.includes(DOOR.split(':')[0]), 'the door host must be among the env host tokens');
  assert.deepEqual(forbiddenDoorHosts(Object.values(serverEnv)), []);
});

test('the door projects carry their new names and the ida projects are gone', () => {
  const result = listConfig();
  assert.equal(result.status, 0, result.stderr);
  const names = parseReport(result.stdout).config.projects.map(project => project.name);

  for (const name of ['front-door-ks', 'front-door-mk', 'setup-door-ks', 'smoke-door']) {
    assert.ok(names.includes(name), `missing project ${name}`);
  }
  assert.deepEqual(
    names.filter(name => /(?:^|-)ida(?:-|$)/u.test(name)),
    []
  );
});

test('a configured door host is kept exactly and drives every door origin', () => {
  const configured = `interdomestik.127.0.0.1.nip.io:${PORT}`;
  const result = listConfig({ NEUTRAL_DOOR_HOST: configured });
  assert.equal(result.status, 0, result.stderr);
  const serverEnv = parseReport(result.stdout).config.webServer.env;

  assert.equal(serverEnv.NEUTRAL_DOOR_HOST, configured);
  assert.equal(serverEnv.BETTER_AUTH_TRUSTED_ORIGINS, `http://${configured}`);
});

test('the retired IDA_HOST name fails the config before any server starts', () => {
  for (const value of [`ida.127.0.0.1.nip.io:${PORT}`, DOOR, '']) {
    const result = listConfig({ IDA_HOST: value });
    assert.notEqual(result.status, 0, `IDA_HOST=${value} was accepted`);
    assert.match(`${result.stdout}\n${result.stderr}`, /IDA_HOST is retired/u);
  }
});

test('every resolved project targets the door and sends no X-Forwarded-Host', () => {
  const reporter = path.join(root, 'scripts/ci/fixtures/e2e-door-config.reporter.mjs');
  const env = { ...process.env, PW_PORT: PORT, PW_FRONT_DOOR: '1', CI: '' };
  for (const key of ['IDA_HOST', 'NEUTRAL_DOOR_HOST', 'PW_EXTERNAL_SERVER']) delete env[key];
  const result = spawnSync(
    process.execPath,
    [cli, 'test', '--list', `--reporter=${reporter}`, 'e2e/gate/legacy-door-redirect.spec.ts'],
    { cwd: webDir, env, encoding: 'utf8', timeout: 120_000 }
  );
  assert.equal(result.status, 0, result.stderr);
  const line = result.stdout.split('\n').find(entry => entry.startsWith('DOOR_CONFIG_PROJECTS '));
  assert.ok(line, result.stdout);
  const projects = JSON.parse(line.slice('DOOR_CONFIG_PROJECTS '.length));

  assert.ok(projects.length > 10, `only ${projects.length} projects resolved`);
  for (const project of projects) {
    assert.equal(new URL(project.baseURL).origin, DOOR_ORIGIN, project.name);
    const headers = Object.keys(project.extraHTTPHeaders).map(name => name.toLowerCase());
    assert.equal(headers.includes('x-forwarded-host'), false, project.name);
  }
});

test('the forbidden door host check catches every value format and ignores lookalikes', () => {
  for (const value of [
    'http://ks.localhost:3000',
    'http://KS.localhost:3000',
    'interdomestik.localhost:3000, ks.localhost:3000',
    '["http://ks.localhost:3000"]',
    '{"ks":"http://ks.localhost:3000"}',
    'https://interdomestik.com http://ks.localhost:3000',
    'https://interdomestik.com;http://mk.localhost:3000',
    '--url=http://ks.localhost:3000',
    'https://example.com?redirect=http://ks.localhost:3000',
    'http://ks.localhost.:3000',
    'http://ks.127.0.0.1.nip.io.:3000',
    'http://ks.localhost.attacker.example',
    'http://ida.interdomestik.com',
  ]) {
    assert.equal(forbiddenDoorHosts([value]).length > 0, true, `expected catch for ${value}`);
  }
  for (const value of [
    DOOR_ORIGIN,
    `${DOOR_ORIGIN},http://127.0.0.1:${PORT}`,
    'http://xks.localhost:3000',
    'http://ks.mylocalhost:3000',
    'http://florida.localhost:3000',
    'al.example.org',
  ]) {
    assert.deepEqual(forbiddenDoorHosts([value]), [], `expected pass for ${value}`);
  }
});
