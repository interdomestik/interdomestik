import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { encode, sha256 } from './release-identity/entry.mjs';
import { authenticateRecord, bindRecord } from './release-identity/record.mjs';
import { DOOR_NAMESPACE } from './release-identity/sshsig.mjs';
import {
  makeRecord,
  recordDigest,
  recordFixture,
  signedEnvelope,
  signedRecord,
} from './release-identity-test-record.mjs';
import { doorSigner, hex, signer, world } from './release-identity-test-support.mjs';

const successor = { predecessorRecordSha256: hex('8'), compatibilitySha256: hex('9') };
const other = {
  doorRecordSha256: hex('f'),
  deploymentId: 'dpl_releaseB',
  configSha256: hex('e'),
};

function resign({ material, authorization }, fields) {
  return { ...material, ...signedEnvelope({ ...authorization, ...fields }) };
}

test('A01: a signed first release binds a fresh authorization, independent of historical expiry', t => {
  const { material, expected, authorization } = recordFixture(world(t));
  const result = bindRecord(material, expected);
  assert.equal(result.status, 'RECORD_BOUND');
  assert.deepEqual({ ...result.record }, expected.record);
  assert.deepEqual(result.target, expected.target);
  assert.equal(result.authSha256, sha256(material.envelopeBytes));
  const later = { ...expected, now: authorization.expiresAt };
  assert.throws(() => bindRecord(material, later), { message: 'ENVELOPE_EXPIRED' });
  assert.deepEqual(authenticateRecord(material, later).target, result.target);
  assert.throws(() => bindRecord(result, expected), { message: 'SIGNED_BYTES_MISSING_OR_SIZE' });
});

test('A02: only the completed digest changes with a new compatibility commitment', t => {
  const w = world(t);
  const bind = planned => {
    const { material, expected } = recordFixture(w, { planned });
    return bindRecord(material, expected);
  };
  const a = bind(successor);
  const b = bind({ ...successor, compatibilitySha256: hex('b') });
  const immutable = makeRecord(successor);
  delete immutable.compatibilitySha256;
  assert.equal(a.identitySha256, recordDigest(immutable));
  assert.equal(b.identitySha256, a.identitySha256);
  assert.notEqual(b.target.doorRecordSha256, a.target.doorRecordSha256);
});

test('A03: both signatures require their own pins, purposes and unchanged bytes', t => {
  const { material, expected } = recordFixture(world(t));
  const invalid = (patch, trust = {}) =>
    assert.throws(() => bindRecord({ ...material, ...patch }, { ...expected, ...trust }), {
      message: 'SIGNATURE_INVALID',
    });
  invalid({}, { doorKey: expected.phaseKey });
  invalid({}, { phaseKey: expected.doorKey });
  invalid({ recordSignature: doorSigner.sign(material.recordBytes) });
  invalid({ envelopeSignature: signer.sign(material.envelopeBytes, DOOR_NAMESPACE) });
  invalid({ recordSignature: material.envelopeSignature });
  invalid({ envelopeSignature: material.recordSignature });
  for (const pin of ['doorKey', 'phaseKey']) {
    const untrusted = { ...material, [pin]: expected[pin], verified: true };
    assert.throws(() => bindRecord(untrusted, { ...expected, [pin]: undefined }), {
      message: 'KEY_PIN_MISMATCH',
    });
  }
  for (const kind of ['record', 'envelope']) {
    const bytes = Buffer.from(material[`${kind}Bytes`]);
    bytes[0] ^= 1;
    invalid({ [`${kind}Bytes`]: bytes });
    const attempt = sig => bindRecord({ ...material, [`${kind}Signature`]: sig }, expected);
    assert.throws(() => attempt(Buffer.from('bad')), { message: 'SIGNATURE_SHAPE_INVALID' });
    for (const sig of [undefined, Buffer.alloc(0), Buffer.alloc(4097)])
      assert.throws(() => attempt(sig), { message: 'SIGNATURE_MISSING_OR_SIZE' });
  }
});

test('A04: genuine signatures do not excuse malformed, ambiguous or noncanonical records', t => {
  const { material, expected } = recordFixture(world(t));
  const reject = (bytes, code) =>
    assert.throws(() => authenticateRecord(signedRecord(bytes), expected), { message: code });
  for (const length of [0, 16_385]) reject(Buffer.alloc(length), 'SIGNED_BYTES_MISSING_OR_SIZE');
  reject(Buffer.from([255]), 'RECORD_JSON_INVALID');
  const text = material.recordBytes.toString();
  reject(Buffer.from(`{"version":1,${text.slice(1)}`), 'RECORD_JSON_INVALID');
  for (const raw of [` ${text}`, `\uFEFF${text}`, JSON.stringify(makeRecord())])
    reject(Buffer.from(raw), 'RECORD_NONCANONICAL');
  const missing = makeRecord();
  delete missing.compatibilitySha256;
  reject(encode(missing), 'RECORD_SHAPE_INVALID');
  for (const fields of [
    { extra: 1 },
    { version: 2 },
    { environment: 'dev' },
    { teamId: 7 },
    { buildId: '' },
    { commitSha: 'short' },
    { deploymentId: 'alias' },
    { hostname: 'example.com' },
    { ledgerCount: 0 },
    { ledgerCount: '127' },
    { ledgerSha256: 'invalid' },
    { imageDigest: hex('a') },
    { predecessorRecordSha256: hex('8') },
    { compatibilitySha256: hex('9') },
    { ...successor, compatibilitySha256: '' },
  ])
    reject(encode(makeRecord(fields)), 'RECORD_SHAPE_INVALID');
});

test('A05: every record expectation and the first-release context are independent', t => {
  const { material, expected } = recordFixture(world(t), { planned: successor });
  const { record } = expected;
  const alternatives = { environment: 'staging', hostname: 'release-b.vercel.app' };
  for (const [key, value] of Object.entries(record)) {
    const changed =
      alternatives[key] ?? (typeof value === 'number' ? value + 1 : `${value.slice(0, -1)}f`);
    assert.notEqual(changed, value, key);
    const trust = { ...expected, record: { ...record, [key]: changed } };
    assert.throws(() => authenticateRecord(material, trust), {
      message: 'RECORD_EXPECTATION_MISMATCH',
    });
  }
  for (const planned of [{}, successor]) {
    const fixture = recordFixture(world(t), { planned });
    for (const firstRelease of [undefined, !fixture.expected.firstRelease])
      assert.throws(
        () => authenticateRecord(fixture.material, { ...fixture.expected, firstRelease }),
        { message: 'RECORD_HISTORY_MISMATCH' }
      );
  }
  const origin = `https://${record.hostname}`;
  assert.throws(() => authenticateRecord(material, { ...expected, origin }), {
    message: 'RECORD_ORIGIN_MISMATCH',
  });
});

test('A05: revoked records, identities and authorizations or unknown revocation state refuse', t => {
  const { material, expected } = recordFixture(world(t));
  const { identitySha256, target, authSha256 } = bindRecord(material, expected);
  const attempt = revokedSha256 => bindRecord(material, { ...expected, revokedSha256 });
  for (const hash of [identitySha256, target.doorRecordSha256, authSha256])
    assert.throws(() => attempt([hash]), { message: 'MATERIAL_REVOKED' });
  for (const invalid of [undefined, ['bad']])
    assert.throws(() => attempt(invalid), { message: 'REVOCATIONS_INVALID' });
});

test('A05: the application origin must belong to the expected environment', t => {
  const w = world(t);
  const verify = (environment, door) => {
    const { material, expected } = recordFixture(w, { planned: { environment, door } });
    return authenticateRecord(material, { ...expected, origin: `https://${door}` });
  };
  for (const [environment, door] of [
    ['staging', 'staging.interdomestik.com'],
    ['production', 'interdomestik.com'],
  ]) {
    assert.equal(verify(environment, door).record.door, door);
    assert.throws(() => verify(environment, 'alt.test'), { message: 'RECORD_ORIGIN_MISMATCH' });
  }
  assert.throws(() => verify('scratch', makeRecord().hostname), {
    message: 'RECORD_ORIGIN_MISMATCH',
  });
});

test('A06: signed deployment B with the same commit, build and artifacts cannot replace A', t => {
  const w = world(t);
  const supplied = { deploymentId: other.deploymentId };
  const { material, expected } = recordFixture(w, { supplied });
  const plannedB = recordFixture(w, { planned: supplied });
  assert.equal(bindRecord(material, plannedB.expected).status, 'RECORD_BOUND');
  assert.throws(() => authenticateRecord(material, expected), {
    message: 'RECORD_EXPECTATION_MISMATCH',
  });
  assert.throws(() => bindRecord(material, expected), { message: 'RECORD_EXPECTATION_MISMATCH' });
});

for (const [key, value] of Object.entries(other)) {
  test(`A06: independent target mismatch on ${key}`, t => {
    const { material, expected } = recordFixture(world(t));
    const target = { ...expected.target, [key]: value };
    assert.throws(() => bindRecord(material, { ...expected, target }), {
      message: 'EXPECTED_TARGET_MISMATCH',
    });
  });

  test(`A07: freshly signed target mismatch on ${key}`, t => {
    const f = recordFixture(world(t));
    const target = { ...f.authorization.target, [key]: value };
    assert.throws(() => bindRecord(resign(f, { target }), f.expected), {
      message: 'TARGET_MISMATCH',
    });
  });
}

test('A08: a genuine authorization must be fresh and match the requested action and scope', t => {
  const w = world(t);
  const f = recordFixture(w);
  const attempt = patch => bindRecord(f.material, { ...f.expected, ...patch });
  for (const target of [undefined, { ...f.expected.target, extra: 1 }])
    assert.throws(() => attempt({ target }), { message: 'EXPECTED_TARGET_INVALID' });
  assert.throws(() => attempt({ action: 'restore' }), { message: 'ENVELOPE_ACTION_MISMATCH' });
  assert.throws(() => attempt({ now: f.authorization.observedAt - 1 }), {
    message: 'ENVELOPE_EXPIRED',
  });
  assert.throws(() => attempt({ now: Number.NaN }), { message: 'ENVELOPE_TIME_INVALID' });
  for (const fields of [
    { teamId: 't' },
    { projectId: 'p' },
    { storeId: 's' },
    { door: 'alt.test' },
    { environment: 'staging' },
  ])
    assert.throws(() => bindRecord(resign(f, fields), f.expected), {
      message: 'ENVELOPE_SCOPE_MISMATCH',
    });
  for (const action of ['open', 'fence']) {
    const { material, expected } = recordFixture(w, { action });
    assert.throws(() => bindRecord(material, expected), { message: 'ACTION_NOT_ALLOWED' });
  }
});

test('A08: a contract must agree on all four immutable deployment fields', t => {
  const f = recordFixture(world(t), { action: 'contract' });
  assert.equal(bindRecord(f.material, f.expected).status, 'RECORD_BOUND');
  for (const fields of [
    { id: other.deploymentId },
    { hostname: 'b.vercel.app' },
    { imageDigest: `sha256:${hex('a')}` },
    { buildDigest: `sha256:${hex('b')}` },
  ]) {
    const deployment = { ...f.authorization.deployment, ...fields };
    assert.throws(() => bindRecord(resign(f, { deployment }), f.expected), {
      message: 'DEPLOYMENT_MISMATCH',
    });
  }
});

test('A09: restore retains a signed via digest or explicit null and refuses omission', t => {
  const f = recordFixture(world(t), { action: 'restore' });
  const bind = viaDoorRecordSha256 => bindRecord(resign(f, { viaDoorRecordSha256 }), f.expected);
  assert.ok(bindRecord(f.material, f.expected).envelope.viaDoorRecordSha256 === null);
  assert.equal(bind(hex('d')).envelope.viaDoorRecordSha256, hex('d'));
  assert.throws(() => bind(), { message: 'ENVELOPE_SHAPE_INVALID' });
});

test('A10: reuse all four caller buffers after snapshot and before the first signature check', t => {
  const fixture = recordFixture(world(t));
  const { expected } = fixture;
  // Small Buffer.from copies come from Node's shared pool, as a caller's buffers may.
  const material = Object.fromEntries(
    Object.entries(fixture.material).map(([key, bytes]) => [key, Buffer.from(bytes)])
  );
  const original = bindRecord(material, expected);
  const result = bindRecord(material, {
    ...expected,
    get doorKey() {
      // Clear the whole backing ArrayBuffer: pooled caller buffers can share it with a naive copy.
      for (const buffer of Object.values(material)) new Uint8Array(buffer.buffer).fill(0);
      return expected.doorKey;
    },
  });
  assert.deepEqual(result, original);
  assert.ok(Object.values(material).every(bytes => bytes.every(byte => byte === 0)));
});

test('A11: repeat binding leaves the scratch store and executor untouched', t => {
  const w = world(t);
  const { material, expected } = recordFixture(w);
  const files = () => readdirSync(w.root, { recursive: true }).sort();
  const before = files();
  const executor = t.mock.fn();
  const input = { ...material, root: w.root, storeDir: w.storeDir, executor };
  assert.deepEqual(bindRecord(input, expected), bindRecord(input, expected));
  assert.equal(executor.mock.callCount(), 0);
  assert.deepEqual(files(), before);
});

test('A11: verifier imports only existing offline validation and signature primitives', () => {
  const source = readFileSync(new URL('release-identity/record.mjs', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/\bfrom ['"]([^'"]+)['"]/gu)].map(match => match[1]);
  assert.deepEqual(
    imports.toSorted((a, b) => a.localeCompare(b)),
    [
      '../migration-phase/proof.mjs',
      './entry.mjs',
      './envelope.mjs',
      './schema.mjs',
      './sshsig.mjs',
      './strict-json.mjs',
    ]
  );
  assert.doesNotMatch(source, /\bimport\s*[('"]|\brequire\s*\(/u);
});
