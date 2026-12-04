import { isDeepStrictEqual } from 'node:util';

const ALL_MODES = ['open-regression', 'closed', 'absent'];
const S5_FILE = 'apps/web/e2e/gate/s5-new-account-otp-secure-save.spec.ts';
const SHA1 = /^[a-f0-9]{40}$/u;
const SHA256 = /^[a-f0-9]{64}$/u;
const ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u;
const digest = (value, pattern) => typeof value === 'string' && pattern.test(value);
const identifier = value => typeof value === 'string' && ID.test(value);
const own = (value, key) => Object.hasOwn(value, key);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const positive = value => Number.isSafeInteger(value) && value > 0;

function requireValue(condition, reason) {
  if (!condition) throw new Error(`CODE_LOGIN_RECEIPT_${reason}`);
}

function validIdentity(value) {
  return (
    object(value) &&
    digest(value.head, SHA1) &&
    digest(value.tree, SHA1) &&
    identifier(value.gateInvocation) &&
    identifier(value.runId)
  );
}

function validTarget(value) {
  return object(value) && ['local', 'confirmed-ci'].includes(value.class) && identifier(value.id);
}

function validFiles(files) {
  return (
    Array.isArray(files) &&
    files.length > 0 &&
    new Set(files).size === files.length &&
    files.every(
      file =>
        typeof file === 'string' &&
        file.length <= 1024 &&
        /^[a-zA-Z0-9_@.-]+(?:\/[a-zA-Z0-9_@.-]+)*$/u.test(file) &&
        file.split('/').every(part => part !== '.' && part !== '..')
    )
  );
}

function validReport(proof) {
  if (!object(proof) || !digest(proof.reportSha256, SHA256) || !validFiles(proof.selectedFiles))
    return false;
  const counts = proof.counts;
  return (
    object(counts) &&
    positive(counts.total) &&
    positive(counts.passed) &&
    Number.isSafeInteger(counts.skipped) &&
    counts.skipped >= 0 &&
    (proof.mode === 'open-regression' || counts.skipped === 0) &&
    counts.passed + counts.skipped === counts.total &&
    counts.failed === 0 &&
    counts.cancelled === 0
  );
}

function validProcess(process, mode, head) {
  return (
    object(process) &&
    process.mode === mode &&
    process.head === head &&
    positive(process.pid) &&
    positive(process.port) &&
    process.port <= 65535 &&
    process.ready === true &&
    (mode === 'closed'
      ? process.keyPresent === true && process.keyValue === 'closed'
      : process.keyPresent === false &&
        !own(process, 'keyValue') &&
        process.envInputsAbsent === true)
  );
}

function validOwner(witness, proof) {
  return (
    object(witness) &&
    witness.project === 'gate-ks-sq' &&
    witness.file === S5_FILE &&
    identifier(witness.testId) &&
    witness.passed === true &&
    witness.reportSha256 === proof.reportSha256 &&
    proof.selectedFiles.includes(S5_FILE)
  );
}

function validateProofObservation(proof, observation, receiptHead, expected) {
  requireValue(
    validReport(proof) &&
      ['reportSha256', 'selectedFiles', 'counts'].every(key =>
        isDeepStrictEqual(proof[key], observation[key])
      ),
    'REPORT'
  );
  if (proof.mode !== 'open-regression' || !expected.requireS5Owner) {
    requireValue(!own(proof, 's5Owner') && !own(observation, 's5Owner'), 'S5_OWNER');
  }
  if (proof.mode !== 'open-regression') {
    requireValue(
      validProcess(observation.servingProcess, proof.mode, expected.head) &&
        validProcess(proof.servingProcess, proof.mode, receiptHead) &&
        isDeepStrictEqual(proof.servingProcess, observation.servingProcess),
      'PROCESS'
    );
  } else if (expected.requireS5Owner) {
    requireValue(
      validOwner(observation.s5Owner, observation) &&
        validOwner(proof.s5Owner, proof) &&
        isDeepStrictEqual(proof.s5Owner, observation.s5Owner),
      'S5_OWNER'
    );
  }
}

// Dormant infrastructure: `expected` must come from the trusted parent after it
// hashes actual report bytes and observes their summaries and final processes.
// A receipt alone never establishes proof, target disposability, or gate authority.
export function validateCodeLoginProofReceipt(receipt, expected) {
  requireValue(validIdentity(expected), 'EXPECTED_IDENTITY');
  requireValue(validTarget(expected.target), 'EXPECTED_TARGET');
  const modes = expected.requiredModes === undefined ? ALL_MODES : expected.requiredModes;
  requireValue(
    [ALL_MODES, ['closed', 'absent']].some(selection => isDeepStrictEqual(modes, selection)),
    'EXPECTED_MODES'
  );
  requireValue(
    typeof expected.requireS5Owner === 'boolean' &&
      (!expected.requireS5Owner || modes.includes('open-regression')),
    'EXPECTED_S5_OWNER'
  );
  requireValue(
    Array.isArray(expected.proofs) &&
      expected.proofs.length === modes.length &&
      expected.proofs.every(
        (proof, index) => object(proof) && proof.mode === modes[index] && validReport(proof)
      ),
    'EXPECTED_REPORT'
  );
  requireValue(
    validIdentity(receipt) &&
      receipt.schema === 1 &&
      ['head', 'tree', 'gateInvocation', 'runId'].every(key => receipt[key] === expected[key]),
    'IDENTITY'
  );
  requireValue(
    validTarget(receipt.target) && isDeepStrictEqual(receipt.target, expected.target),
    'TARGET'
  );
  requireValue(isDeepStrictEqual(receipt.proofModes, modes), 'MODES');
  requireValue(
    Array.isArray(receipt.proofs) &&
      receipt.proofs.length === modes.length &&
      receipt.proofs.every((proof, index) => object(proof) && proof.mode === modes[index]),
    'PROOFS'
  );

  for (const [index, proof] of receipt.proofs.entries()) {
    validateProofObservation(proof, expected.proofs[index], receipt.head, expected);
  }
  const processes = receipt.proofs
    .filter(proof => proof.mode !== 'open-regression')
    .map(proof => proof.servingProcess.pid);
  requireValue(new Set(processes).size === processes.length, 'PROCESS');
  return receipt;
}
