import { execFileSync } from 'node:child_process';
import { channel } from 'node:diagnostics_channel';
import { accessSync, constants, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertCodeLoginProofEnvironment } from './code-login-proof-environment.mjs';
import { codeLoginProofPaths } from './code-login-proof-paths.mjs';

export function prepareCodeLoginProofServer({ mode, checkout, server, head, env = process.env }) {
  if (mode !== 'closed' && mode !== 'absent') {
    throw new Error('Unsupported closed code-login proof mode.');
  }
  const port = Number(env.PORT);
  const runId = env.INTERDOMESTIK_CODE_LOGIN_PROOF_RUN;
  if (
    !/^[a-f0-9]{40}$/u.test(head) ||
    typeof runId !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(runId) ||
    !Number.isInteger(port) ||
    String(port) !== env.PORT ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error('The closed code-login proof has an invalid serving-process identity.');
  }
  const standalone = path.join(realpathSync(checkout), 'apps/web/.next/standalone');
  const entry = realpathSync(server);
  if (
    realpathSync(standalone) !== standalone ||
    !entry.startsWith(`${standalone}${path.sep}`) ||
    path.basename(entry) !== 'server.js'
  ) {
    throw new Error('The closed code-login proof entry is outside the standalone artifact.');
  }
  if (!statSync(entry).isFile())
    throw new Error('The closed code-login proof entry is not a file.');

  if (mode === 'closed') env.IDENTITY_CODE_LOGIN = 'closed';
  else delete env.IDENTITY_CODE_LOGIN;
  assertCodeLoginProofEnvironment({ mode, env, checkout, standalone });

  const attestation = { mode, head, runId, pid: process.pid, port, keyPresent: mode === 'closed' };
  if (mode === 'closed') attestation.keyValue = 'closed';
  else attestation.envInputsAbsent = true;
  return { entry, attestation };
}

export function recordReadyCodeLoginProof(file, attestation) {
  const requests = channel('http.server.response.finish');
  function record({ request, response }) {
    if (
      request.url !== '/robots.txt' ||
      request.socket.localAddress !== '127.0.0.1' ||
      request.socket.localPort !== attestation.port ||
      response.statusCode < 200 ||
      response.statusCode >= 300
    ) {
      return;
    }
    requests.unsubscribe(record);
    writeFileSync(file, JSON.stringify({ ...attestation, ready: true }) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
  }
  requests.subscribe(record);
  return () => requests.unsubscribe(record);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [mode, server, ...extra] = process.argv.slice(2);
  const proof = codeLoginProofPaths();
  if (
    !server ||
    extra.length ||
    !proof ||
    proof.mode !== mode ||
    process.env.INTERDOMESTIK_CODE_LOGIN_PROOF_REPORT !== proof.file('report.json') ||
    process.env.PW_EXTERNAL_SERVER === '1' ||
    process.env.PW_REUSE_SERVER !== '0' ||
    !['127.0.0.1', 'localhost', '::1'].includes(process.env.HOSTNAME)
  ) {
    throw new Error('The closed code-login proof requires a fresh loopback serving process.');
  }
  const checkout = fileURLToPath(new URL('../../', import.meta.url));
  accessSync(path.join(checkout, 'apps/web/src/lib/auth/code-login-admission.ts'), constants.R_OK);
  const head = execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], {
    cwd: checkout,
    encoding: 'utf8',
  }).trim();
  const { entry, attestation } = prepareCodeLoginProofServer({ mode, checkout, server, head });
  recordReadyCodeLoginProof(proof.file('server.json'), attestation);
  await import(pathToFileURL(entry).href);
}
