import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';

const action = yaml.load(
  readFileSync(
    new URL('../../.github/actions/ci-audit-verdict/action.yml', import.meta.url),
    'utf8'
  )
);
const verify = action.runs.steps.find(step => step.name === 'Verify audit contract matrix');
const pages = '[{"total_count":1,"jobs":[{"id":41,"name":"successful fetch"}]}]';

function runVerify(t, { failures = 0, invalidPages = 0, verifier = 0, matrix = 'success' } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'hosted-audit-fetch-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const trace = path.join(dir, 'trace');
  const received = path.join(dir, 'received');
  writeFileSync(trace, '');
  writeFileSync(received, '');

  const stubs = `
gh() {
  local attempt
  attempt=$(awk '/^fetch / { count++ } END { print count + 1 }' "$TRACE")
  printf 'fetch %s\\n' "$attempt" >> "$TRACE"
  if [[ "$attempt" -le "$FETCH_FAILURES" ]]; then
    printf '%s' '[{"total_count":1,"jobs":[{"id":41,"name":"failed fetch"}]}]'
    return 1
  fi
  printf '%s' "$VALID_PAGES"
}
sleep() { printf 'sleep %s\\n' "$1" >> "$TRACE"; }
node() {
  local observation
  observation=$(awk '/^verify / { count++ } END { print count + 1 }' "$TRACE")
  printf 'verify %s\\n' "$*" >> "$TRACE"
  cat > "$RECEIVED"
  if [[ "$observation" -le "$INVALID_PAGES" ]]; then
    return 75
  fi
  return "$VERIFY_STATUS"
}`;
  const result = spawnSync('/bin/bash', ['-o', 'pipefail', '-ec', stubs + '\n' + verify.run], {
    encoding: 'utf8',
    input: '',
    timeout: 5_000,
    env: {
      PATH: '/usr/bin:/bin',
      TRACE: trace,
      RECEIVED: received,
      VALID_PAGES: pages,
      FETCH_FAILURES: String(failures),
      INVALID_PAGES: String(invalidPages),
      VERIFY_STATUS: String(verifier),
      AUDIT_CONTRACTS_ENABLED: 'true',
      AUDIT_MATRIX_RESULT: matrix,
      GITHUB_REPOSITORY: 'example/repository',
      GITHUB_RUN_ID: '41',
    },
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null, result.stderr);
  return {
    status: result.status,
    stdout: result.stdout,
    trace: readFileSync(trace, 'utf8').trim().split('\n'),
    received: readFileSync(received, 'utf8'),
  };
}

const verifierCall = 'verify scripts/ci/hosted-audit-contracts.mjs verify';

test('retries fetch twice with short backoff, then verifies only successful output', t => {
  const result = runVerify(t, { failures: 2 });
  assert.equal(result.status, 0, result.stdout);
  assert.deepEqual(result.trace, [
    'fetch 1',
    'sleep 1',
    'fetch 2',
    'sleep 2',
    'fetch 3',
    verifierCall,
  ]);
  assert.equal(result.received, pages);
});

test('fails closed after three fetch failures without handing the payload to the verifier', t => {
  const result = runVerify(t, { failures: 9 });
  assert.equal(result.status, 1, result.stdout);
  assert.deepEqual(result.trace, ['fetch 1', 'sleep 1', 'fetch 2', 'sleep 2', 'fetch 3']);
  assert.equal(result.received, '');
  assert.match(result.stdout, /Rerun the audit job/u);
});

test('a blocking verdict after a successful fetch fails the job without another attempt', t => {
  const result = runVerify(t, { verifier: 1 });
  assert.equal(result.status, 1, result.stdout);
  assert.deepEqual(result.trace, ['fetch 1', verifierCall]);
  assert.equal(result.received, pages);
});

test('an unsuccessful matrix still reaches the verifier without fetching pages', t => {
  const result = runVerify(t, { matrix: 'failure', verifier: 1 });
  assert.equal(result.status, 1, result.stdout);
  assert.deepEqual(result.trace, [verifierCall]);
  assert.equal(result.received, '');
});

test('invalid pages use the same three-attempt budget and refetch each time', t => {
  const result = runVerify(t, { invalidPages: 2 });
  assert.equal(result.status, 0, result.stdout);
  assert.deepEqual(result.trace, [
    'fetch 1',
    verifierCall,
    'sleep 1',
    'fetch 2',
    verifierCall,
    'sleep 2',
    'fetch 3',
    verifierCall,
  ]);
});

test('transport failures and invalid pages share the retry budget', t => {
  const result = runVerify(t, { failures: 1, invalidPages: 1 });
  assert.equal(result.status, 0, result.stdout);
  assert.deepEqual(result.trace, [
    'fetch 1',
    'sleep 1',
    'fetch 2',
    verifierCall,
    'sleep 2',
    'fetch 3',
    verifierCall,
  ]);
});

test('three invalid responses fail the job with the final rerun message', t => {
  const result = runVerify(t, { invalidPages: 4 });
  assert.equal(result.status, 1, result.stdout);
  assert.deepEqual(result.trace, [
    'fetch 1',
    verifierCall,
    'sleep 1',
    'fetch 2',
    verifierCall,
    'sleep 2',
    'fetch 3',
    verifierCall,
  ]);
  assert.match(result.stdout, /Rerun the audit job/u);
});
