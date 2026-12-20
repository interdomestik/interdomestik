import { readFileSync } from 'node:fs';
import { encode, sha256 } from './release-identity/entry.mjs';
import { readEntries } from './release-identity/journal.mjs';
import { DOOR_NAMESPACE } from './release-identity/sshsig.mjs';
import {
  IDENTITY,
  doorSigner,
  envelope,
  foldOf,
  hex,
  sign,
  signer,
} from './release-identity-test-support.mjs';

const pin = source => source.key.split(' ', 2).join(' ');

export function makeRecord(fields = {}) {
  return {
    version: 1,
    ...IDENTITY,
    teamId: 'team_scratch',
    projectId: 'prj_scratch',
    commitSha: 'a'.repeat(40),
    buildId: 'build-71',
    deploymentId: 'dpl_releaseA',
    hostname: 'release-a.vercel.app',
    imageDigest: `sha256:${hex('1')}`,
    buildDigest: `sha256:${hex('2')}`,
    configSha256: hex('3'),
    provenanceSha256: hex('4'),
    journalSha256: hex('5'),
    registrySha256: hex('6'),
    ledgerCount: 127,
    ledgerSha256: hex('7'),
    predecessorRecordSha256: null,
    compatibilitySha256: null,
    ...fields,
  };
}

// Independent encoding oracle for the flat v1 record and its immutable subset.
export const recordDigest = value =>
  sha256(
    JSON.stringify(
      value,
      Object.keys(value).toSorted((a, b) => (a < b ? -1 : Number(a > b)))
    )
  );

export function recordTarget(record) {
  return {
    doorRecordSha256: recordDigest(record),
    deploymentId: record.deploymentId,
    configSha256: record.configSha256,
  };
}

export function signedRecord(recordBytes) {
  return { recordBytes, recordSignature: doorSigner.sign(recordBytes, DOOR_NAMESPACE) };
}

export function signedEnvelope(value) {
  const { bytes, signature } = sign(value);
  return { envelopeBytes: bytes, envelopeSignature: signature };
}

export function resignQualification({ input, authorization }, fields, omit) {
  const next = { ...authorization, ...fields };
  if (omit) delete next[omit];
  return { ...input, material: { ...input.material, ...signedEnvelope(next) } };
}

export function refusedFenceEnd(bytes) {
  return encode({ ...JSON.parse(bytes), outcome: 'refused', code: 'FENCE_REFUSED' });
}

// The trusted plan is separate from both signed messages. A substitution can change the entire
// supplied deployment and its authorization without changing any expectation.
export function recordFixture(
  w,
  { action = 'verify', planned = {}, supplied = {}, authorizationFields = {} } = {}
) {
  const record = makeRecord(planned);
  const candidate = makeRecord({ ...planned, ...supplied });
  const authorization = envelope(w, { action, fields: { target: recordTarget(candidate) } });
  if (action === 'contract') {
    const { deploymentId, hostname, imageDigest, buildDigest } = candidate;
    Object.assign(authorization.deployment, {
      id: deploymentId,
      hostname,
      imageDigest,
      buildDigest,
    });
  }
  Object.assign(authorization, authorizationFields);
  return {
    authorization,
    material: { ...signedRecord(encode(candidate)), ...signedEnvelope(authorization) },
    expected: {
      record,
      firstRelease: record.predecessorRecordSha256 === null,
      origin: 'https://door.scratch.test',
      doorKey: pin(doorSigner),
      phaseKey: pin(signer),
      revokedSha256: [],
      target: recordTarget(record),
      action,
      now: Date.now(),
    },
  };
}

export const observedLedger = entries => ({ status: 'established', entries });
export const testLedgerDigest = entries => sha256(JSON.stringify(entries));

function a1Journal() {
  const path = new URL('../../packages/database/drizzle/', import.meta.url);
  const { entries } = JSON.parse(readFileSync(new URL('meta/_journal.json', path), 'utf8'));
  return {
    entries: entries.slice(0, 128).map(({ tag, idx, when }) => ({
      tag,
      idx,
      when,
      hash: sha256(readFileSync(new URL(`${tag}.sql`, path))),
    })),
    contracts: [113],
    journalSha256: '520296f1d7ecabeb822e89a550443c404a5e335498a18abb9774530c6ee36182',
    registrySha256: 'f0138437180375365479dac9a7af701dc3b3281e72773eda2b6c93c768b8adca',
  };
}

const signedHistory = record => ({
  material: signedRecord(encode(record)),
  expected: { record, firstRelease: record.predecessorRecordSha256 === null },
});

function releaseFields(journal, count = journal.entries.length) {
  return {
    journalSha256: journal.journalSha256,
    registrySha256: journal.registrySha256,
    ledgerCount: count,
    ledgerSha256: testLedgerDigest(journal.entries.slice(0, count)),
  };
}

export function safeguardsFor(record) {
  return {
    writerContractSha256: hex('1'),
    grants: { writer: hex('2'), reader: hex('3') },
    configSha256: record.configSha256,
    ingressPolicySha256: hex('4'),
    serviceClosures: { referrals: hex('5'), uploads: hex('6') },
  };
}

export function successorRelease(journal, predecessor, name, write = encode, fields = {}) {
  const prior = predecessor.expected.record;
  const candidate = makeRecord({
    ...releaseFields(journal),
    buildId: `build-${name}`,
    deploymentId: `dpl_release${name}`,
    hostname: `release-${name.toLowerCase()}.vercel.app`,
    configSha256: sha256(name),
    predecessorRecordSha256: recordTarget(prior).doorRecordSha256,
    ...fields,
  });
  const immutable = { ...candidate };
  delete immutable.compatibilitySha256;
  const compatibilityBytes = write({
    version: 1,
    identitySha256: recordDigest(immutable),
    predecessorRecordSha256: candidate.predecessorRecordSha256,
    journalSha256: journal.journalSha256,
    interval: {
      minCount: prior.ledgerCount,
      maxCount: journal.entries.length,
      orderedHashes: journal.entries.slice(prior.ledgerCount).map(entry => entry.hash),
    },
    safeguards: safeguardsFor(prior),
  });
  return {
    ...signedHistory({ ...candidate, compatibilitySha256: sha256(compatibilityBytes) }),
    compatibilityBytes,
  };
}

export function rollbackFixture() {
  const journal = a1Journal();
  const first = signedHistory(makeRecord(releaseFields(journal)));
  const a = signedHistory(makeRecord(releaseFields(journal, 112)));
  return {
    journal,
    first,
    a,
    b: successorRelease(journal, a, 'B'),
    c: successorRelease(journal, a, 'C'),
  };
}

export function restoreRequest(w, { a, b, journal }, mode) {
  const options = { action: 'restore', compatibilityBytes: b.compatibilityBytes };
  if (mode === 'R1') Object.assign(options, { current: b, predecessor: a });
  if (mode === 'R2') Object.assign(options, { current: a, failedPromotion: b, count: 114 });
  if (mode === 'R3')
    Object.assign(options, { current: a, count: 112, compatibilityBytes: undefined });
  options.authorizationFields = {
    viaDoorRecordSha256: mode === 'R3' ? null : recordTarget(b.expected.record).doorRecordSha256,
  };
  return qualificationRequest(w, a, journal, options);
}

export function invalidCompatibility(releases) {
  const { journal, a } = releases;
  const cases = [
    ['COMPATIBILITY_IDENTITY_MISMATCH', doc => ({ ...doc, predecessorRecordSha256: hex('0') })],
    ['COMPATIBILITY_IDENTITY_MISMATCH', doc => ({ ...doc, identitySha256: hex('0') })],
    ['COMPATIBILITY_IDENTITY_MISMATCH', doc => ({ ...doc, journalSha256: hex('0') })],
    [
      'COMPATIBILITY_INTERVAL_MISMATCH',
      doc => ({
        ...doc,
        interval: {
          ...doc.interval,
          minCount: doc.interval.minCount + 3,
          orderedHashes: doc.interval.orderedHashes.slice(3),
        },
      }),
    ],
    [
      'COMPATIBILITY_INTERVAL_MISMATCH',
      doc => ({
        ...doc,
        interval: { ...doc.interval, orderedHashes: doc.interval.orderedHashes.toReversed() },
      }),
    ],
    ...Object.entries(safeguardsFor(a.expected.record)).map(([key, value]) => [
      'COMPATIBILITY_SAFEGUARDS_MISMATCH',
      doc => ({
        ...doc,
        safeguards: {
          ...doc.safeguards,
          [key]: typeof value === 'string' ? hex('0') : { other: hex('0') },
        },
      }),
    ]),
  ];
  const shapeCases = [
    ['COMPATIBILITY_SHAPE_INVALID', doc => encode({ ...doc, extra: true })],
    ['COMPATIBILITY_JSON_INVALID', () => Buffer.from('{"version":1,"version":1}')],
    ['COMPATIBILITY_JSON_INVALID', () => Buffer.from([0xff])],
    ['COMPATIBILITY_MISSING_OR_SIZE', () => Buffer.alloc(16_385)],
    ['COMPATIBILITY_NONCANONICAL', doc => Buffer.from(` ${encode(doc)}`)],
  ];
  return [...cases.map(([code, edit]) => [code, doc => encode(edit(doc))]), ...shapeCases].map(
    ([code, write]) => [code, successorRelease(journal, a, 'B', write)]
  );
}

export function qualificationRequest(w, release, journal, options = {}) {
  const {
    action = 'verify',
    authorizationFields,
    current = null,
    predecessor = null,
    failedPromotion = null,
    count = journal.entries.length,
    compatibilityBytes,
  } = options;
  const { material, expected, authorization } = recordFixture(w, {
    action,
    planned: release.expected.record,
    authorizationFields,
  });
  const { fenceId, headSha256 } = foldOf(w);
  const safeguards = safeguardsFor(expected.record);
  return {
    authorization,
    input: {
      material,
      expected,
      identity: w.store.identity,
      entries: readEntries(w.store.journal),
      history: { current, predecessor, failedPromotion },
      journal,
      observation: {
        fenceId,
        headSha256,
        ledger: observedLedger(journal.entries.slice(0, count)),
        safeguards: structuredClone(safeguards),
      },
      policy: { validUntil: expected.now + 60_000, safeguards },
      manifest: {
        sha256: hex('f'),
        expandCount: 113,
        expandLedgerSha256: testLedgerDigest(journal.entries.slice(0, 113)),
      },
      compatibilityBytes,
    },
  };
}
