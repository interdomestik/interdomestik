import assert from 'node:assert/strict';
import { validateCodeLoginProofReceipt } from './code-login-proof-receipt.mjs';

const head = 'a'.repeat(40);
const tree = 'b'.repeat(40);
export const modes = ['open-regression', 'closed', 'absent'];
export const s5File = 'apps/web/e2e/gate/s5-new-account-otp-secure-save.spec.ts';

export function fixture(requiredModes = modes) {
  const proofs = requiredModes.map((mode, index) => ({
    mode,
    reportSha256: String(index + 1).repeat(64),
    selectedFiles:
      mode === 'open-regression' ? [s5File] : ['apps/web/e2e/code-login-closed.proof.ts'],
    counts: { total: 2, passed: 2, failed: 0, skipped: 0, cancelled: 0 },
    ...(mode === 'open-regression'
      ? {
          s5Owner: {
            project: 'gate-ks-sq',
            file: s5File,
            testId: 'canonical-s5',
            reportSha256: String(index + 1).repeat(64),
            passed: true,
          },
        }
      : {
          servingProcess: {
            mode,
            head,
            pid: 1000 + index,
            port: 4300 + index,
            keyPresent: mode === 'closed',
            ready: true,
            ...(mode === 'closed' ? { keyValue: 'closed' } : { envInputsAbsent: true }),
          },
        }),
  }));
  const receipt = {
    schema: 1,
    head,
    tree,
    gateInvocation: 'standalone-build-and-full-e2e',
    runId: 'gate-run-01',
    target: { class: 'local', id: 'scratch-01' },
    proofModes: [...requiredModes],
    proofs,
  };
  const expected = {
    head,
    tree,
    gateInvocation: receipt.gateInvocation,
    runId: receipt.runId,
    target: structuredClone(receipt.target),
    requiredModes: [...requiredModes],
    requireS5Owner: requiredModes.includes('open-regression'),
    proofs: structuredClone(proofs),
  };
  return { receipt, expected };
}

export function rejects(change, code, expectedChange = () => {}) {
  const { receipt, expected } = fixture();
  change(receipt);
  expectedChange(expected);
  assert.throws(() => validateCodeLoginProofReceipt(receipt, expected), new RegExp(code, 'u'));
}
