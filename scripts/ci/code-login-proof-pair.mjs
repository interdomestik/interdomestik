#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { parseCodeLoginProofInvocation } from './code-login-proof-invocation.mjs';
import {
  pendingCodeLoginVerifier,
  reserveVerifierCodeLoginPair,
  verifyCodeLoginPair,
  writeVerifierCodeLoginPair,
} from './code-login-proof-pair-evidence.mjs';
import { codeLoginProofPaths, createCodeLoginProofRoot } from './code-login-proof-paths.mjs';
import { withCodeLoginProofServices } from './code-login-proof-services.mjs';
import { runCodeLoginProof } from './code-login-proof.mjs';
import { verifierCodeLoginCommand } from './verification-evidence/manifest.mjs';
import { publishRecord } from './verify-machine-records.mjs';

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
  return provision(
    async (env, lease) => {
      const closedDirectory = createCodeLoginProofRoot();
      const openDirectory = selected.openCommand ? createCodeLoginProofRoot() : undefined;
      const directories = [
        ...(openDirectory ? [path.join(openDirectory, 'open-regression')] : []),
        ...closedModes.map(mode => path.join(closedDirectory, mode)),
      ];
      // Machine acceptance reopens this exclusive reservation rather than trusting a submitted path.
      // The lease ID comes from the queued verifier's own pending record.
      if (run) reserveVerifierCodeLoginPair(run, { lease, directories });
      const open = selected.openCommand
        ? await runProof(['--open-regression', '--', ...selected.openCommand], {
            root,
            env: { ...env, IDENTITY_CODE_LOGIN: 'open' },
            allocateRoot: () => openDirectory,
          })
        : undefined;
      const closed = await runProof(['--closed-proof'], {
        root,
        env,
        allocateRoot: () => closedDirectory,
      });
      if (
        (open && (!sameSource(closed, open) || open.directory !== openDirectory)) ||
        closed.directory !== closedDirectory ||
        closed.runId !== lease.run
      )
        throw new Error('Code-login proof sources differ.');

      const { head, tree, runId, target } = closed;
      const requiredModes = open ? pairedModes : closedModes;
      const evidence = {
        parentRunId,
        command: selected.command,
        openProjects: selected.projects,
        directories,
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
        runId: lease.run,
        parentRunId,
        openProjects: selected.projects,
        command: selected.command,
        gateInvocation: selected.invocation,
        requiredModes,
        directories,
        appPort: lease.appPort,
        requireS5Owner: selected.projects.includes('gate-ks-sq'),
      };
      const receipt = verifyCodeLoginPair(evidence, expected);
      if (run) writeVerifierCodeLoginPair(evidence, run);
      const manifest = {
        ...receipt,
        parentRunId,
        command: selected.command,
        openProjects: selected.projects,
        appPort: lease.appPort,
      };
      publishRecord(
        codeLoginProofPaths(path.join(closedDirectory, 'closed')).file('pair-manifest.json'),
        manifest
      );
      return manifest;
    },
    parentRunId ? { proofRun: parentRunId } : undefined
  );
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const root = execFileSync('/usr/bin/git', ['rev-parse', '--show-toplevel'], {
      cwd: fileURLToPath(new URL('../../', import.meta.url)),
      encoding: 'utf8',
    }).trim();
    const receipt = await runCodeLoginPair(process.argv.slice(2), { root });
    console.log(JSON.stringify({ codeLoginProof: receipt }));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
