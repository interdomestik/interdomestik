import assert from 'node:assert/strict';
import test from 'node:test';
import { observeCodeLoginProofReport } from './code-login-proof-report.mjs';

const head = 'a'.repeat(40);
const s5 = 'gate/s5-new-account-otp-secure-save.spec.ts';
const proof = 'code-login-closed.proof.ts';
function spec(file, id, projectName, skip = false) {
  return {
    file,
    id,
    tests: [
      {
        projectName,
        expectedStatus: skip ? 'skipped' : 'passed',
        status: skip ? 'skipped' : 'expected',
        results: [{ status: skip ? 'skipped' : 'passed' }],
      },
    ],
  };
}
function report(...specs) {
  return Buffer.from(JSON.stringify({ errors: [], suites: [{ specs }] }));
}

test('the exact KS S5 witness must pass, while its existing MK skip is counted', () => {
  const ks = spec(s5, 'ks01', 'gate-ks-sq');
  const mk = spec(s5, 'mk01', 'gate-mk-contract', true);
  const evidence = observeCodeLoginProofReport(report(ks, mk), {
    head,
    mode: 'open-regression',
    ownsS5: true,
  });
  assert.deepEqual(evidence.counts, { total: 2, passed: 1, failed: 0, skipped: 1, cancelled: 0 });
  assert.equal(evidence.s5Owner.testId, 'ks01');
  assert.equal(evidence.s5Owner.reportSha256, evidence.reportSha256);
  assert.throws(
    () =>
      observeCodeLoginProofReport(report(spec(s5, 'ks01', 'gate-ks-sq', true)), {
        head,
        mode: 'open-regression',
        ownsS5: true,
      }),
    /CODE_LOGIN_REPORT/
  );
  assert.throws(
    () => observeCodeLoginProofReport(report(ks), { head, mode: 'open-regression', ownsS5: false }),
    /CODE_LOGIN_REPORT/
  );
});

test('absent proof has exact selection and rejects a skipped case or a retry', () => {
  const expected = { head, mode: 'absent' };
  const passing = spec(proof, 'absence01', 'gate-ks-sq');
  assert.equal(observeCodeLoginProofReport(report(passing), expected).counts.passed, 1);
  assert.throws(
    () =>
      observeCodeLoginProofReport(report(spec(proof, 'absence01', 'gate-ks-sq', true)), expected),
    /CODE_LOGIN_REPORT/
  );
  assert.throws(
    () =>
      observeCodeLoginProofReport(
        report(spec('different.proof.ts', 'other', 'gate-ks-sq')),
        expected
      ),
    /CODE_LOGIN_REPORT/
  );
  passing.tests[0].results.unshift({ status: 'failed' });
  assert.throws(() => observeCodeLoginProofReport(report(passing), expected), /CODE_LOGIN_REPORT/);
});

test('closed proof retains the full draft and price counts', () => {
  const cases = [
    spec(proof, 'closed01', 'gate-ks-sq'),
    ...Array.from({ length: 11 }, (_, i) =>
      spec('gate/account-draft-continuity.spec.ts', `draft${i}`, 'gate-ks-sq')
    ),
    ...Array.from({ length: 4 }, (_, i) =>
      spec('pricing-otp-security.spec.ts', `price${i}`, 'gate-ks-sq')
    ),
  ];
  const expected = { head, mode: 'closed' };
  assert.equal(observeCodeLoginProofReport(report(...cases), expected).counts.passed, 16);
  for (const input of [
    Buffer.alloc(0),
    Buffer.from('invalid'),
    report(),
    report(...cases.slice(0, -1)),
  ]) {
    assert.throws(() => observeCodeLoginProofReport(input, expected), /CODE_LOGIN_REPORT/);
  }
});
