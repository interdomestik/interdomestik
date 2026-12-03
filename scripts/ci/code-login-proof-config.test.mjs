import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = relative => readFileSync(new URL(relative, import.meta.url), 'utf8');

test('the opt-in config selects the closed KS proof and forces owned-server settings', () => {
  const config = read('../../apps/web/playwright.code-login-proof.config.ts');
  assert.match(config, /loadConfig\('\.\/playwright\.config\.ts'\)/u);
  assert.match(config, /candidate\.name === 'gate-ks-sq'/u);
  assert.match(config, /gate\/account-draft-continuity\.spec\.ts/u);
  assert.match(config, /pricing-otp-security\.spec\.ts/u);
  assert.match(config, /code-login-closed\.proof\.ts/u);
  assert.match(config, /reuseExistingServer: false/u);
  assert.match(config, /PW_EXTERNAL_SERVER: '0'/u);
  assert.match(config, /PW_REUSE_SERVER: '0'/u);
});

test('only proof commands select the alternate config and use isolated state', () => {
  const canonical = read('../../apps/web/playwright.config.ts');
  const config = read('../../apps/web/playwright.code-login-proof.config.ts');
  const runner = read('../run-e2e-lane.mjs');
  const proof = read('./code-login-proof.mjs');
  assert.doesNotMatch(canonical, /INTERDOMESTIK_CODE_LOGIN/u);
  assert.match(runner, /proofDirectory \? \[proofConfigArg\] : \[\]/u);
  assert.match(proof, /invocation\.needsStateSetup \? \[\.\.\.commandArgs, proofConfigArg\]/u);
  assert.match(config, /checkProofGateState\(directory, fastGates\)/u);
  assert.match(config, /projectWithProofState/u);
  assert.match(config, /reporter: proofReporters/u);
});

test('the existing launcher opts in only from its inherited mode and delegates after loading env', () => {
  const launcher = read('../e2e-webserver.sh');
  const snapshot = launcher.indexOf('INHERITED_CODE_LOGIN_PROOF_MODE=');
  const loader = launcher.indexOf('load_env_file "${ROOT_DIR}/.env"');
  const proof = launcher.indexOf('/scripts/ci/code-login-proof-server.mjs');
  const original = launcher.indexOf('exec node "${STANDALONE_SERVER}"');
  assert.ok(snapshot > 0 && snapshot < loader && loader < proof && proof < original);
  assert.match(launcher, /if \[\[ -n "\$\{INHERITED_CODE_LOGIN_PROOF_MODE\}" \]\]; then/u);
});
