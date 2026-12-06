#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { proofConfigArg } from './code-login-proof-config.mjs';
import { codeLoginProofLease, localProofContainerInspector } from './code-login-proof-lease.mjs';
import { parseCodeLoginProofInvocation } from './code-login-proof-invocation.mjs';
import { codeLoginProofPaths, createCodeLoginProofRoot } from './code-login-proof-paths.mjs';
import { validateCodeLoginProofReceipt } from './code-login-proof-receipt.mjs';
import { observeCodeLoginProofReport } from './code-login-proof-report.mjs';
import { assertCodeLoginProofTargets } from './code-login-proof-targets.mjs';
import { runDetachedCommand } from './run-detached-command.mjs';
import { readBytes } from './verification-evidence/bytes.mjs';
import { localEnvFiles } from './verify-machine-env-files.mjs';

const POLICY = 'apps/web/src/lib/auth/code-login-admission.ts';
const OPEN_REPORT = 'INTERDOMESTIK_CODE_LOGIN_OPEN_REPORT';
const CLOSED_REPORT = 'INTERDOMESTIK_CODE_LOGIN_PROOF_REPORT';
const PROOF_MODE = 'INTERDOMESTIK_CODE_LOGIN_PROOF_MODE';
const PROOF_DIRECTORY = 'INTERDOMESTIK_CODE_LOGIN_PROOF_DIRECTORY';
const PROOF_SETUP = 'INTERDOMESTIK_CODE_LOGIN_PROOF_SETUP';

function readCheckoutIdentity(root) {
  const git = (...args) =>
    execFileSync('/usr/bin/git', args, { cwd: root, encoding: 'utf8' }).trim();
  if (git('status', '--porcelain') !== '')
    throw new Error('Code-login proof requires a clean checkout.');
  return { head: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}') };
}

async function freeLoopbackPort(port) {
  await new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', () =>
      reject(new Error('Code-login proof application port is unavailable.'))
    );
    server.listen({ host: '127.0.0.1', port, exclusive: true }, () => server.close(resolve));
  });
}

function servingProcess(file, { head, mode, port, runId }) {
  let processEvidence;
  try {
    processEvidence = JSON.parse(readBytes(file, 4096).toString('utf8'));
  } catch {
    throw new Error('Code-login proof is missing its serving-process attestation.');
  }
  if (
    processEvidence?.head !== head ||
    processEvidence.mode !== mode ||
    processEvidence.runId !== runId ||
    processEvidence.port !== port ||
    processEvidence.ready !== true
  ) {
    throw new Error('Code-login proof received an unrelated serving-process attestation.');
  }
  return processEvidence;
}

function proofChildEnvironment(env, port) {
  const childEnv = {
    ...env,
    E2E_DATABASE_URL: env.E2E_DATABASE_URL || env.DATABASE_URL,
    BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET || randomBytes(32).toString('base64url'),
    PW_EXTERNAL_SERVER: '0',
    PW_REUSE_SERVER: '0',
    INTERDOMESTIK_TASK_OWNS_PORT: '0',
    INTERDOMESTIK_CODE_LOGIN_DISPOSABLE_ONLY: '1',
    PW_PORT: String(port),
    PORT: String(port),
    HOSTNAME: '127.0.0.1',
  };
  for (const name of [OPEN_REPORT, CLOSED_REPORT, PROOF_MODE, PROOF_DIRECTORY, PROOF_SETUP])
    delete childEnv[name];
  delete childEnv.PLAYWRIGHT_JSON_OUTPUT_FILE;
  return childEnv;
}

function setupProofState(run, root, env) {
  return run('node', ['scripts/run-e2e-lane.mjs', 'state'], {
    cwd: root,
    env: { ...env, [PROOF_SETUP]: '1' },
  });
}

async function runOpenProofGate({ invocation, run, root, stepEnv, report, assertFree, port }) {
  if (invocation.needsStateSetup) {
    await run('bash', ['scripts/m4-gatekeeper.sh'], { cwd: root, env: stepEnv });
    await setupProofState(run, root, stepEnv);
    await assertFree(port);
  }
  const [command, ...commandArgs] = invocation.command;
  await run(command, invocation.needsStateSetup ? [...commandArgs, proofConfigArg] : commandArgs, {
    cwd: root,
    env: { ...stepEnv, [OPEN_REPORT]: report },
  });
}

async function runClosedProofGate(mode, { run, root, stepEnv, report, assertFree, port }) {
  if (mode === 'closed') stepEnv.IDENTITY_CODE_LOGIN = 'closed';
  else delete stepEnv.IDENTITY_CODE_LOGIN;
  await run('bash', ['scripts/m4-gatekeeper.sh'], { cwd: root, env: stepEnv });
  await setupProofState(run, root, stepEnv);
  await assertFree(port);
  await run(
    'pnpm',
    ['--filter', '@interdomestik/web', 'exec', 'playwright', 'test', proofConfigArg],
    {
      cwd: root,
      env: { ...stepEnv, [CLOSED_REPORT]: report, [PROOF_MODE]: mode },
    }
  );
}

async function runProofMode(
  mode,
  { directory, childEnv, invocation, run, root, assertFree, port, head, runId }
) {
  const modeDirectory = path.join(directory, mode);
  mkdirSync(modeDirectory, { mode: 0o700 });
  const paths = codeLoginProofPaths(modeDirectory);
  const report = paths.file('report.json');
  const stepEnv = { ...childEnv, [PROOF_DIRECTORY]: modeDirectory };
  const gate = { invocation, run, root, stepEnv, report, assertFree, port };
  const open = mode === 'open-regression';
  if (open) await runOpenProofGate(gate);
  else await runClosedProofGate(mode, gate);

  const proof = observeCodeLoginProofReport(readBytes(paths.file('report.json')), {
    head,
    mode,
    projects: invocation.projects,
  });
  if (!open)
    proof.servingProcess = servingProcess(paths.file('server.json'), {
      head,
      mode,
      port,
      runId,
    });
  await assertFree(port);
  writeFileSync(
    paths.file('binding.json'),
    JSON.stringify({ head, mode, runId, port, reportSha256: proof.reportSha256 }) + '\n',
    { flag: 'wx', mode: 0o600 }
  );
  return proof;
}

export async function runCodeLoginProof(
  args,
  {
    root,
    env = process.env,
    observeLease = input => codeLoginProofLease(input, localProofContainerInspector(input)),
    readSource = readCheckoutIdentity,
    assertFree = freeLoopbackPort,
    allocateRoot = createCodeLoginProofRoot,
    run = runDetachedCommand,
  }
) {
  const invocation = parseCodeLoginProofInvocation(args);
  if (!existsSync(path.join(root, POLICY)))
    throw new Error('Code-login policy implementation is unavailable.');
  const open = invocation.mode === 'open-regression';
  if (env.PW_EXTERNAL_SERVER === '1' || (open && env.IDENTITY_CODE_LOGIN !== 'open')) {
    throw new Error('Code-login proof requires explicit mode authority and a fresh server.');
  }
  const envFiles = localEnvFiles(root);
  if (envFiles.files.length || envFiles.unsearched.length) {
    throw new Error('Code-login proof requires a checkout without loadable environment files.');
  }
  const lease = observeLease(env);
  assertCodeLoginProofTargets(env, lease);
  const port = Number(new URL(lease.appOrigin).port);
  const source = readSource(root);

  const childEnv = proofChildEnvironment(env, port);
  await assertFree(port);
  const directory = allocateRoot();
  const context = {
    directory,
    childEnv,
    invocation,
    run,
    root,
    assertFree,
    port,
    head: source.head,
    runId: lease.run,
  };
  const modes = open ? ['open-regression'] : ['closed', 'absent'];
  // The modes use the same leased port. Finish and verify one before starting the next.
  const proofs = open
    ? [await runProofMode('open-regression', context)]
    : [await runProofMode('closed', context), await runProofMode('absent', context)];

  const current = readSource(root);
  if (current.head !== source.head || current.tree !== source.tree) {
    throw new Error('Code-login proof checkout identity changed during execution.');
  }
  const receipt = {
    schema: 1,
    ...source,
    runId: lease.run,
    target: { class: 'local', id: lease.run },
    gateInvocation: invocation.mode,
    proofModes: modes,
    proofs,
  };
  if (!open)
    validateCodeLoginProofReceipt(receipt, {
      ...source,
      runId: lease.run,
      target: receipt.target,
      gateInvocation: invocation.mode,
      requiredModes: modes,
      requireS5Owner: false,
      proofs,
    });
  writeFileSync(path.join(directory, 'receipt.json'), JSON.stringify(receipt) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  return { ...receipt, directory };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const proof = await runCodeLoginProof(process.argv.slice(2), { root });
    process.stdout.write(
      `Code-login proof receipt: ${path.join(proof.directory, 'receipt.json')}\n`
    );
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
