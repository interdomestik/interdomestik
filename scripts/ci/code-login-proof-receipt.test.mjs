import assert from 'node:assert/strict';
import test from 'node:test';
import { validateCodeLoginProofReceipt } from './code-login-proof-receipt.mjs';

const head = 'a'.repeat(40);
const tree = 'b'.repeat(40);
const modes = ['open-regression', 'closed', 'absent'];
const s5File = 'apps/web/e2e/gate/s5-new-account-otp-secure-save.spec.ts';

function fixture(requiredModes = modes) {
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

function rejects(change, code, expectedChange = () => {}) {
  const { receipt, expected } = fixture();
  change(receipt);
  expectedChange(expected);
  assert.throws(() => validateCodeLoginProofReceipt(receipt, expected), new RegExp(code, 'u'));
}

test('validates the complete mode set against separately supplied report observations', () => {
  const { receipt, expected } = fixture();
  const before = structuredClone({ receipt, expected });
  assert.deepEqual(validateCodeLoginProofReceipt(receipt, expected), receipt);
  assert.deepEqual({ receipt, expected }, before);
});

test('allows explicit pilot closed selections without claiming canonical S5', () => {
  for (const selected of [['closed', 'absent']]) {
    const { receipt, expected } = fixture(selected);
    assert.deepEqual(validateCodeLoginProofReceipt(receipt, expected), receipt);
  }
});

test('defaults the trusted mode selection to all three proofs', () => {
  const { receipt, expected } = fixture();
  delete expected.requiredModes;
  assert.deepEqual(validateCodeLoginProofReceipt(receipt, expected), receipt);
});

test('rejects malformed or mismatched outer identities and target', () => {
  for (const [field, value] of [
    ['schema', 2],
    ['head', 'c'.repeat(40)],
    ['tree', 'd'.repeat(40)],
    ['gateInvocation', 'other-gate'],
    ['runId', 'other-run'],
  ])
    rejects(receipt => {
      receipt[field] = value;
    }, 'IDENTITY');
  for (const target of [
    null,
    { class: 'production', id: 'scratch-01' },
    { class: 'local', id: 'other' },
  ]) {
    rejects(receipt => {
      receipt.target = target;
    }, 'TARGET');
  }
  for (const change of [
    expected => {
      expected.head = '';
    },
    expected => {
      expected.tree = 'b'.repeat(64);
    },
    expected => {
      expected.runId = ' ';
    },
    expected => {
      expected.target.class = 'remote';
    },
  ]) {
    const { receipt, expected } = fixture();
    change(expected);
    assert.throws(() => validateCodeLoginProofReceipt(receipt, expected), /EXPECTED/u);
  }
});

test('rejects omitted, duplicate and unsupported proof modes', () => {
  for (const proofModes of [[], ['open-regression'], [...modes, 'closed'], [...modes, 'empty']]) {
    rejects(receipt => {
      receipt.proofModes = proofModes;
    }, 'MODES');
  }
  for (const requiredModes of [
    [],
    ['open-regression'],
    ['closed'],
    ['absent'],
    [...modes, 'closed'],
  ]) {
    const { receipt, expected } = fixture();
    expected.requiredModes = requiredModes;
    assert.throws(() => validateCodeLoginProofReceipt(receipt, expected), /EXPECTED_MODES/u);
  }
  rejects(receipt => {
    receipt.proofs.pop();
  }, 'PROOFS');
  rejects(receipt => {
    receipt.proofs[2].mode = 'closed';
  }, 'PROOFS');
});

test('requires an independently observed digest, selection and successful nonempty report', () => {
  rejects(receipt => {
    receipt.proofs[0].reportSha256 = 'f'.repeat(64);
  }, 'REPORT');
  rejects(receipt => {
    receipt.proofs[0].selectedFiles = ['apps/web/e2e/other.spec.ts'];
  }, 'REPORT');
  rejects(receipt => {
    receipt.proofs[0].counts.total = 9;
  }, 'REPORT');
  const { receipt, expected } = fixture();
  delete expected.proofs;
  assert.throws(() => validateCodeLoginProofReceipt(receipt, expected), /EXPECTED_REPORT/u);
  for (const patch of [
    { total: 0, passed: 0 },
    { failed: 1 },
    { skipped: 1 },
    { cancelled: 1 },
    { passed: 1 },
    { total: 2.5 },
  ]) {
    const { receipt: candidate, expected: observation } = fixture();
    Object.assign(candidate.proofs[0].counts, patch);
    Object.assign(observation.proofs[0].counts, patch);
    assert.throws(() => validateCodeLoginProofReceipt(candidate, observation), /REPORT/u);
  }
});

test('rejects repeated or unsafe report selection even if the observation repeats it', () => {
  for (const selectedFiles of [
    [],
    [s5File, s5File],
    ['../e2e/spec.ts'],
    ['/absolute/spec.ts'],
    ['e2e\\spec.ts'],
    ['e2e/./spec.ts'],
  ]) {
    const { receipt, expected } = fixture();
    receipt.proofs[0].selectedFiles = selectedFiles;
    expected.proofs[0].selectedFiles = selectedFiles;
    assert.throws(() => validateCodeLoginProofReceipt(receipt, expected), /REPORT/u);
  }
});

test('binds observed legacy open-gate skips without allowing skips in the closed proofs', () => {
  const { receipt, expected } = fixture();
  for (const source of [receipt, expected]) {
    source.proofs[0].counts.total += 1;
    source.proofs[0].counts.skipped = 1;
  }
  assert.doesNotThrow(() => validateCodeLoginProofReceipt(receipt, expected));
  receipt.proofs[0].counts.total += 1;
  receipt.proofs[0].counts.skipped += 1;
  assert.throws(() => validateCodeLoginProofReceipt(receipt, expected), /REPORT/u);
  for (const source of [receipt, expected]) {
    source.proofs[1].counts.total += 1;
    source.proofs[1].counts.skipped = 1;
  }
  assert.throws(() => validateCodeLoginProofReceipt(receipt, expected), /EXPECTED_REPORT/u);
});

test('binds closed and absent process attestations to the trusted observation', () => {
  for (const patch of [
    { mode: 'open-regression' },
    { head: 'f'.repeat(40) },
    { pid: 0 },
    { pid: 9000 },
    { port: 0 },
    { port: 65536 },
    { port: 5000 },
    { keyPresent: false },
    { keyValue: '' },
  ])
    rejects(receipt => {
      Object.assign(receipt.proofs[1].servingProcess, patch);
    }, 'PROCESS');
  rejects(receipt => {
    delete receipt.proofs[1].servingProcess;
  }, 'PROCESS');
  rejects(receipt => {
    receipt.proofs[2].servingProcess.keyPresent = true;
  }, 'PROCESS');
  rejects(receipt => {
    receipt.proofs[2].servingProcess.keyValue = '';
  }, 'PROCESS');
  const { receipt, expected } = fixture();
  receipt.proofs[2].servingProcess.pid = receipt.proofs[1].servingProcess.pid;
  expected.proofs[2].servingProcess.pid = expected.proofs[1].servingProcess.pid;
  assert.throws(() => validateCodeLoginProofReceipt(receipt, expected), /PROCESS/u);
});

test('requires the canonical S5 witness only under the trusted owner requirement', () => {
  rejects(receipt => {
    delete receipt.proofs[0].s5Owner;
  }, 'S5_OWNER');
  for (const patch of [
    { project: 'gate-mk-contract' },
    { passed: false },
    { reportSha256: 'f'.repeat(64) },
    { testId: 'another' },
  ]) {
    rejects(receipt => {
      Object.assign(receipt.proofs[0].s5Owner, patch);
    }, 'S5_OWNER');
  }
  const { receipt, expected } = fixture();
  expected.requireS5Owner = false;
  delete receipt.proofs[0].s5Owner;
  delete expected.proofs[0].s5Owner;
  assert.deepEqual(validateCodeLoginProofReceipt(receipt, expected), receipt);
});

test('requires explicit trusted owner settings and rejects missing invocation identity', () => {
  for (const value of [undefined, null, 'true']) {
    const { receipt, expected } = fixture();
    expected.requireS5Owner = value;
    assert.throws(() => validateCodeLoginProofReceipt(receipt, expected), /EXPECTED_S5_OWNER/u);
  }
  const { receipt, expected } = fixture(['closed', 'absent']);
  expected.requireS5Owner = true;
  assert.throws(() => validateCodeLoginProofReceipt(receipt, expected), /EXPECTED_S5_OWNER/u);
  for (const key of ['gateInvocation', 'runId']) {
    const { receipt: candidate, expected: observation } = fixture();
    delete candidate[key];
    delete observation[key];
    assert.throws(
      () => validateCodeLoginProofReceipt(candidate, observation),
      /EXPECTED_IDENTITY/u
    );
  }
});

test('refuses ownership claims when trusted settings do not require S5', () => {
  for (const side of ['receipt', 'expected']) {
    const candidate = fixture();
    candidate.expected.requireS5Owner = false;
    delete candidate.receipt.proofs[0].s5Owner;
    delete candidate.expected.proofs[0].s5Owner;
    candidate[side].proofs[0].s5Owner = null;
    assert.throws(
      () => validateCodeLoginProofReceipt(candidate.receipt, candidate.expected),
      /S5_OWNER/u
    );
    for (const index of [1, 2]) {
      const other = fixture();
      other[side].proofs[index].s5Owner = other.receipt.proofs[0].s5Owner;
      assert.throws(
        () => validateCodeLoginProofReceipt(other.receipt, other.expected),
        /S5_OWNER/u
      );
    }
  }
});

test('rejects coerced digest fields even when both sides repeat them', () => {
  for (const field of ['head', 'tree']) {
    const { receipt, expected } = fixture();
    receipt[field] = [receipt[field]];
    expected[field] = [expected[field]];
    assert.throws(() => validateCodeLoginProofReceipt(receipt, expected), /EXPECTED_IDENTITY/u);
  }
  for (const reportSha256 of [['1'.repeat(64)], { toString: () => '1'.repeat(64) }]) {
    const { receipt, expected } = fixture();
    receipt.proofs[0].reportSha256 = reportSha256;
    expected.proofs[0].reportSha256 = reportSha256;
    assert.throws(() => validateCodeLoginProofReceipt(receipt, expected), /EXPECTED_REPORT/u);
  }
});
