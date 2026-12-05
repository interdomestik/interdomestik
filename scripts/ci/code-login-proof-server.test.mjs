import assert from 'node:assert/strict';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer, get } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  prepareCodeLoginProofServer,
  recordReadyCodeLoginProof,
} from './code-login-proof-server.mjs';

function fixture(t) {
  const checkout = mkdtempSync(path.join(tmpdir(), 'code-login-server-'));
  t.after(() => rmSync(checkout, { recursive: true, force: true }));
  const standalone = path.join(checkout, 'apps/web/.next/standalone');
  mkdirSync(standalone, { recursive: true });
  const server = path.join(standalone, 'server.js');
  writeFileSync(server, '// proof fixture\n');
  return { checkout, standalone, server, head: 'a'.repeat(40) };
}

test('final preparation applies and attests the closed setting before loading the app', t => {
  const env = {
    PORT: '4300',
    INTERDOMESTIK_CODE_LOGIN_PROOF_RUN: 'synthetic-run',
    IDENTITY_CODE_LOGIN: 'open',
  };
  const options = fixture(t);
  const result = prepareCodeLoginProofServer({ ...options, env, mode: 'closed' });
  assert.equal(env.IDENTITY_CODE_LOGIN, 'closed');
  assert.deepEqual(result.attestation, {
    mode: 'closed',
    head: options.head,
    runId: 'synthetic-run',
    pid: process.pid,
    port: 4300,
    keyPresent: true,
    keyValue: 'closed',
  });
});

test('the absent preparation removes the key and refuses environment files', t => {
  const env = {
    PORT: '4300',
    INTERDOMESTIK_CODE_LOGIN_PROOF_RUN: 'synthetic-run',
    IDENTITY_CODE_LOGIN: '',
  };
  const options = fixture(t);
  const result = prepareCodeLoginProofServer({ ...options, env, mode: 'absent' });
  assert.equal(Object.hasOwn(env, 'IDENTITY_CODE_LOGIN'), false);
  assert.equal(result.attestation.mode, 'absent');
  assert.equal(result.attestation.keyPresent, false);
  assert.equal(result.attestation.envInputsAbsent, true);
  assert.equal(Object.hasOwn(result.attestation, 'keyValue'), false);
  writeFileSync(path.join(options.standalone, '.env.local'), 'IDENTITY_CODE_LOGIN=closed\n');
  assert.throws(
    () => prepareCodeLoginProofServer({ ...options, env, mode: 'absent' }),
    /loadable environment files/u
  );
});

test('preparation refuses an open mode, invalid identity, or an escaped standalone entry', t => {
  const options = fixture(t);
  const env = { PORT: '4300', INTERDOMESTIK_CODE_LOGIN_PROOF_RUN: 'synthetic-run' };
  assert.throws(
    () => prepareCodeLoginProofServer({ ...options, env, mode: 'open' }),
    /Unsupported closed code-login proof mode/u
  );
  assert.throws(
    () => prepareCodeLoginProofServer({ ...options, env: { ...env, PORT: '0' }, mode: 'closed' }),
    /invalid serving-process identity/u
  );
  assert.throws(
    () => prepareCodeLoginProofServer({ ...options, env: { PORT: '4300' }, mode: 'closed' }),
    /invalid serving-process identity/u
  );
  const external = path.join(options.checkout, 'server.js');
  writeFileSync(external, '// outside standalone\n');
  const escape = path.join(options.standalone, 'escape');
  symlinkSync(options.checkout, escape);
  assert.throws(
    () =>
      prepareCodeLoginProofServer({
        ...options,
        env,
        mode: 'closed',
        server: path.join(escape, 'server.js'),
      }),
    /outside the standalone artifact/u
  );
});

test('attestation comes from a completed readiness response on the leased listener', async t => {
  const { standalone } = fixture(t);
  const evidence = path.join(standalone, 'ready.json');
  let successful = false;
  const listener = createServer((_, response) => {
    response.statusCode = successful ? 200 : 503;
    response.end();
  });
  await once(listener.listen(0, '127.0.0.1'), 'listening');
  t.after(() => new Promise(resolve => listener.close(resolve)));
  const port = listener.address().port;
  const attestation = { pid: process.pid, port };
  t.after(recordReadyCodeLoginProof(evidence, attestation));
  const request = async requestPath => {
    const [response] = await once(get(`http://127.0.0.1:${port}${requestPath}`), 'response');
    response.resume();
    await once(response, 'end');
  };
  assert.equal(existsSync(evidence), false);
  await request('/robots.txt');
  assert.equal(existsSync(evidence), false);
  successful = true;
  await request('/wrong');
  assert.equal(existsSync(evidence), false);
  await request('/robots.txt');
  assert.deepEqual(JSON.parse(readFileSync(evidence, 'utf8')), { ...attestation, ready: true });
});
