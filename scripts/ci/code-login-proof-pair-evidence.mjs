import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { codeLoginProofPaths } from './code-login-proof-paths.mjs';
import { validateCodeLoginProofReceipt } from './code-login-proof-receipt.mjs';
import { observeCodeLoginProofReport } from './code-login-proof-report.mjs';
import { readBytes } from './verification-evidence/bytes.mjs';
import { verifierCodeLoginCommand } from './verification-evidence/manifest.mjs';
import { readShellStart } from './verify-machine-pending.mjs';
import { recordDirectory, pendingRecordPath, publishRecord } from './verify-machine-records.mjs';
import { sha256Hex } from './verify-machine-marker.mjs';

const lane = 'pr-verify';
const runIdPattern = /^[a-z\d-]{1,128}$/iu;
const completeModes = ['open-regression', 'closed', 'absent'];
const policyFile = 'apps/web/src/lib/auth/code-login-admission.ts';

export function codeLoginPolicyActive(root) {
  return existsSync(path.join(root, policyFile));
}

function refuse() {
  throw new Error('Required code-login pair evidence was refused.');
}

function safeRun(runId) {
  if (typeof runId !== 'string' || !runIdPattern.test(runId)) refuse();
  return runId;
}

const pairFile = (directory, runId) =>
  path.join(directory, `code-login-pair-${safeRun(runId)}.json`);

function gitIdentity(root) {
  const git = ref =>
    execFileSync('/usr/bin/git', ['rev-parse', ref], { cwd: root, encoding: 'utf8' }).trim();
  return { head: git('HEAD'), tree: git('HEAD^{tree}') };
}

function observedProof(directory, mode, head, openProjects) {
  const proofPath = codeLoginProofPaths(directory);
  if (!proofPath || proofPath.mode !== mode) refuse();
  const proof = observeCodeLoginProofReport(readBytes(proofPath.file('report.json')), {
    mode,
    head,
    ...(mode === 'open-regression' && { projects: openProjects }),
  });
  if (mode !== 'open-regression') {
    proof.servingProcess = JSON.parse(readBytes(proofPath.file('server.json'), 4096));
  }
  return proof;
}

export function verifyCodeLoginPair(evidence, expected) {
  const { receipt, directories, openProjects, command } = evidence ?? {};
  const { head, tree, gateInvocation, runId, requireS5Owner, requiredModes } = expected;
  if (
    !Array.isArray(directories) ||
    directories.length !== requiredModes.length ||
    !Array.isArray(openProjects) ||
    !isDeepStrictEqual(openProjects, expected.openProjects) ||
    command !== expected.command ||
    !isDeepStrictEqual(evidence.parentRunId, expected.parentRunId)
  )
    refuse();
  const proofs = requiredModes.map((mode, i) =>
    observedProof(directories[i], mode, head, openProjects)
  );
  return validateCodeLoginProofReceipt(receipt, {
    head,
    tree,
    gateInvocation,
    runId,
    target: { class: 'local', id: runId },
    requiredModes,
    requireS5Owner,
    proofs,
  });
}

export function verifierPairExpectations(root, runId) {
  return {
    ...gitIdentity(root),
    gateInvocation: 'pr-verify',
    command: verifierCodeLoginCommand,
    parentRunId: runId,
    requiredModes: completeModes,
    requireS5Owner: true,
    openProjects: ['gate-ks-sq', 'gate-mk-mk'],
  };
}

export function pendingCodeLoginVerifier(root) {
  const pid = process.ppid;
  const start = readShellStart(pid);
  if (!start) refuse();
  const directory = recordDirectory({ platform: process.platform });
  const record = JSON.parse(readBytes(pendingRecordPath(directory, root, lane, `${pid}@${start}`)));
  if (record.lane !== lane || record.shellPid !== pid || record.shellStart !== start) refuse();
  const expected = verifierPairExpectations(root, record.runId);
  if (expected.head !== record.head) refuse();
  return { directory, record, expected };
}

export function writeVerifierCodeLoginPair(evidence, { directory, record, expected }) {
  const receipt = verifyCodeLoginPair(evidence, { ...expected, runId: evidence.receipt.runId });
  publishRecord(pairFile(directory, record.runId), { ...evidence, receipt });
}

export function acceptVerifierCodeLoginPair(root, directory, record) {
  const bytes = readBytes(pairFile(directory, record.runId));
  const evidence = JSON.parse(bytes);
  const expected = verifierPairExpectations(root, record.runId);
  if (expected.head !== record.head) refuse();
  verifyCodeLoginPair(evidence, { ...expected, runId: evidence.receipt.runId });
  return sha256Hex(bytes);
}
