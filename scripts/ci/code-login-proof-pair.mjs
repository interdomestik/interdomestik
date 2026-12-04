#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { parseCodeLoginProofInvocation } from './code-login-proof-invocation.mjs';
import {
  pendingCodeLoginVerifier,
  verifyCodeLoginPair,
  writeVerifierCodeLoginPair,
} from './code-login-proof-pair-evidence.mjs';
import { withCodeLoginProofServices } from './code-login-proof-services.mjs';
import { runCodeLoginProof } from './code-login-proof.mjs';
import { verifierCodeLoginCommand } from './verification-evidence/manifest.mjs';

const fullGate = ['pnpm', 'e2e:gate'];
const closedModes = ['closed', 'absent'];
const pairedModes = ['open-regression', ...closedModes];

export function parseCodeLoginPair(args) {
  if (args.length === 1 && args[0] === '--closed-only') {
    return { invocation: 'closed-only', command: '--closed-only', projects: [] };
  }
  const forVerifier = args.length === 1 && args[0] === '--verifier';
  const command = forVerifier ? fullGate : args[0] === '--' && args.slice(1);
  if (command === false) throw new Error('Code-login proof selection was refused.');
  const { projects } = parseCodeLoginProofInvocation(['--open-regression', '--', ...command]);
  return {
    invocation: forVerifier ? 'pr-verify' : 'paired',
    command: forVerifier ? verifierCodeLoginCommand : command.join(' '),
    openCommand: command,
    projects,
    forVerifier,
  };
}

function sameSource(expected, result) {
  return ['head', 'tree', 'runId'].every(key => result[key] === expected[key]);
}

export async function runCodeLoginPair(
  args,
  {
    root,
    provision = withCodeLoginProofServices,
    runProof = runCodeLoginProof,
    verifier = pendingCodeLoginVerifier,
    hosted = process.env.GITHUB_ACTIONS === 'true',
  }
) {
  const selected = parseCodeLoginPair(args);
  // Hosted RC has no machine stamp. It still executes and validates the whole pair.
  const run = selected.forVerifier && !hosted ? verifier(root) : undefined;
  const parentRunId = run?.record.runId ?? null;
  return provision(async env => {
    const open = selected.openCommand
      ? await runProof(['--open-regression', '--', ...selected.openCommand], {
          root,
          env: { ...env, IDENTITY_CODE_LOGIN: 'open' },
        })
      : undefined;
    const closed = await runProof(['--closed-proof'], { root, env });
    if (open && !sameSource(closed, open)) throw new Error('Code-login proof sources differ.');

    const { head, tree, runId, target } = closed;
    const requiredModes = open ? pairedModes : closedModes;
    const evidence = {
      parentRunId,
      command: selected.command,
      openProjects: selected.projects,
      directories: [
        ...(open ? [path.join(open.directory, 'open-regression')] : []),
        ...closedModes.map(mode => path.join(closed.directory, mode)),
      ],
      receipt: {
        schema: 1,
        head,
        tree,
        runId,
        target,
        gateInvocation: selected.invocation,
        proofModes: requiredModes,
        proofs: [...(open?.proofs ?? []), ...closed.proofs],
      },
    };
    const expected = {
      head,
      tree,
      runId,
      parentRunId,
      openProjects: selected.projects,
      command: selected.command,
      gateInvocation: selected.invocation,
      requiredModes,
      requireS5Owner: selected.projects.includes('gate-ks-sq'),
    };
    verifyCodeLoginPair(evidence, expected);
    if (run) writeVerifierCodeLoginPair(evidence, run);
    return evidence.receipt;
  });
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const root = execFileSync('/usr/bin/git', ['rev-parse', '--show-toplevel'], {
      cwd: fileURLToPath(new URL('../../', import.meta.url)),
      encoding: 'utf8',
    }).trim();
    const receipt = await runCodeLoginPair(process.argv.slice(2), { root });
    const modes = receipt.proofs.map(({ mode, counts, reportSha256 }) => ({
      mode,
      counts,
      reportSha256,
    }));
    console.log(JSON.stringify({ codeLoginProof: modes, head: receipt.head, tree: receipt.tree }));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
