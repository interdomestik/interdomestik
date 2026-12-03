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

const drafts = (project, count = 11) =>
  Array.from({ length: count }, (_, index) =>
    spec('gate/account-draft-continuity.spec.ts', `${project}-draft${index}`, project)
  );

test('open evidence requires all 11 drafts per exact project and the canonical S5 witness', () => {
  const ks = 'gate-ks-sq';
  const mk = 'gate-mk-contract';
  const s5Pass = spec(s5, 'ks01', ks);
  const s5Skip = spec(s5, 'mk01', mk, true);
  const options = { head, mode: 'open-regression', projects: [ks, mk] };
  const evidence = observeCodeLoginProofReport(
    report(s5Pass, s5Skip, ...drafts(ks), ...drafts(mk)),
    options
  );
  assert.deepEqual(evidence.counts, { total: 24, passed: 23, failed: 0, skipped: 1, cancelled: 0 });
  assert.equal(evidence.s5Owner.testId, 'ks01');
  assert.equal(evidence.s5Owner.reportSha256, evidence.reportSha256);
  for (const input of [
    report(s5Pass),
    report(s5Pass, s5Skip, ...drafts(ks), ...drafts(mk, 10)),
    report(spec(s5, 'ks01', ks, true), s5Skip, ...drafts(ks), ...drafts(mk)),
    report(s5Pass, s5Skip, ...drafts(ks), ...drafts('gate-mk-mk')),
    report(s5Pass, s5Skip, ...drafts(ks), ...drafts(mk), ...drafts(mk, 1)),
  ]) {
    assert.throws(() => observeCodeLoginProofReport(input, options), /CODE_LOGIN_REPORT/);
  }
  assert.equal(
    observeCodeLoginProofReport(report(s5Skip, ...drafts(mk)), { ...options, projects: [mk] })
      .counts.passed,
    11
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
