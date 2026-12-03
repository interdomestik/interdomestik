import { execFileSync } from 'node:child_process';
import { accessSync, constants, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertCodeLoginProofEnvironment } from './code-login-proof-environment.mjs';

export function prepareCodeLoginProofServer({ mode, checkout, server, head, env = process.env }) {
  if (mode !== 'closed' && mode !== 'absent') {
    throw new Error('Unsupported closed code-login proof mode.');
  }
  const port = Number(env.PORT);
  if (
    !/^[a-f0-9]{40}$/u.test(head) ||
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

  const attestation = { mode, head, pid: process.pid, port, keyPresent: mode === 'closed' };
  if (mode === 'closed') attestation.keyValue = 'closed';
  return { entry, attestation };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [mode, server, ...extra] = process.argv.slice(2);
  const report = process.env.INTERDOMESTIK_CODE_LOGIN_PROOF_REPORT;
  if (
    !server ||
    extra.length ||
    !report ||
    !path.isAbsolute(report) ||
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
  writeFileSync(
    path.join(path.dirname(report), 'server.json'),
    JSON.stringify(attestation) + '\n',
    {
      flag: 'wx',
      mode: 0o600,
    }
  );
  await import(pathToFileURL(entry).href);
}
