import assert from 'node:assert/strict';
import test from 'node:test';
import { checkEnvelopeWindow, parseEnvelope } from './release-identity/envelope.mjs';
import { canonical, parseBytes, parseStrict } from './release-identity/strict-json.mjs';
import { verifyDoorRecordSignature, verifyEnvelopeSignature } from './release-identity/sshsig.mjs';
import { doorSigner, envelope, sign, signer, world } from './release-identity-test-support.mjs';

const key = value => value.key.trim().split(' ').slice(0, 2).join(' ');
const refuses = (fn, code) => assert.throws(fn, error => error.message === code, code);
const bytes = value => Buffer.from(JSON.stringify(value));

test('strict JSON refuses duplicate keys, prototype keys, floats, trailing text and deep nesting', () => {
  refuses(() => parseStrict('{"a":1,"a":2}', 'X'), 'X_JSON_INVALID');
  refuses(() => parseStrict('{"__proto__":{}}', 'X'), 'X_JSON_INVALID');
  refuses(() => parseStrict('{"a":1.5}', 'X'), 'X_JSON_INVALID');
  refuses(() => parseStrict('{"a":1e3}', 'X'), 'X_JSON_INVALID');
  refuses(() => parseStrict('{"a":01}', 'X'), 'X_JSON_INVALID');
  refuses(() => parseStrict('{"a":1} x', 'X'), 'X_JSON_INVALID');
  refuses(() => parseStrict('{"a":1,}', 'X'), 'X_JSON_INVALID');
  refuses(() => parseStrict('[[[[[[[[1]]]]]]]]', 'X'), 'X_JSON_INVALID');
  refuses(() => parseStrict('{"a":9007199254740993}', 'X'), 'X_JSON_INVALID');
  assert.deepEqual(
    { ...parseStrict('{"a":[1,"b",null,true],"c":{"d":-2}}', 'X') },
    {
      a: [1, 'b', null, true],
      c: parseStrict('{"d":-2}', 'X'),
    }
  );
});

test('byte input is bounded and strict: missing, empty, oversized, invalid UTF-8, not an object', () => {
  refuses(() => parseBytes(undefined, 'ENVELOPE'), 'ENVELOPE_MISSING_OR_SIZE');
  refuses(() => parseBytes(Buffer.alloc(0), 'ENVELOPE'), 'ENVELOPE_MISSING_OR_SIZE');
  refuses(() => parseBytes(Buffer.alloc(16_385, 32), 'ENVELOPE'), 'ENVELOPE_MISSING_OR_SIZE');
  refuses(() => parseBytes(Buffer.from([0xff, 0xfe]), 'ENVELOPE'), 'ENVELOPE_JSON_INVALID');
  refuses(() => parseBytes(Buffer.from('not json'), 'ENVELOPE'), 'ENVELOPE_JSON_INVALID');
  refuses(() => parseBytes(Buffer.from('[1]'), 'ENVELOPE'), 'ENVELOPE_SHAPE_INVALID');
  refuses(() => parseBytes(Buffer.from('"x"'), 'ENVELOPE'), 'ENVELOPE_SHAPE_INVALID');
});

test('canonical form sorts keys and is stable', () => {
  assert.equal(
    canonical({ b: [1, { z: null, a: 'x' }], a: true }),
    '{"a":true,"b":[1,{"a":"x","z":null}]}'
  );
  refuses(() => canonical({ a: 1.5 }), 'CANONICAL_UNSUPPORTED');
});

test('accepts a well-formed v2 envelope for each of the five actions', t => {
  const w = world(t);
  for (const action of ['fence', 'contract', 'verify', 'restore', 'open']) {
    const value = envelope(w, { action });
    assert.equal(parseEnvelope(bytes(value)).action, action);
  }
});

test('schema refuses missing, extra, mistyped and wrongly shaped fields', t => {
  const w = world(t);
  const base = envelope(w);
  const bad = (change, code = 'ENVELOPE_SHAPE_INVALID') => {
    const value = structuredClone(base);
    change(value);
    refuses(() => parseEnvelope(bytes(value)), code);
  };
  bad(v => delete v.generation);
  bad(v => delete v.continuity);
  bad(v => delete v.resolves, 'ENVELOPE_SHAPE_INVALID');
  bad(v => (v.extra = 1));
  bad(v => (v.version = 1));
  bad(v => (v.version = '2'));
  bad(v => (v.action = 'promote'));
  bad(v => (v.environment = 'dev'));
  bad(v => (v.generation = 0));
  bad(v => (v.generation = 1.5), 'ENVELOPE_JSON_INVALID');
  bad(v => (v.priorState = 'pending'));
  bad(v => (v.priorHeadSha256 = 'abc'));
  bad(v => (v.attempt = 'A'.repeat(64)));
  bad(v => (v.target.extra = 1));
  bad(v => delete v.target.configSha256);
  bad(v => (v.door = 'Door.EXAMPLE'));
  bad(v => (v.continuity.fenceId = 'other'), 'ENVELOPE_CONTINUITY_INVALID');
  bad(
    v => (v.continuity.exclusiveUntil = v.continuity.exclusiveFrom),
    'ENVELOPE_CONTINUITY_INVALID'
  );
  bad(v => (v.expiresAt = v.observedAt + 11 * 60_000), 'ENVELOPE_WINDOW_INVALID');
  bad(v => (v.alias.updatedAt = v.observedAt + 1), 'ENVELOPE_WINDOW_INVALID');
  bad(v => (v.drain.outstandingWrites = 1), 'ENVELOPE_DRAIN_INVALID');
  bad(v => (v.resolves = [{ generation: 1 }]), 'ENVELOPE_RESOLVES_INVALID');
  const contract = envelope(w, { action: 'contract' });
  delete contract.manifestSha256;
  refuses(() => parseEnvelope(bytes(contract)), 'ENVELOPE_SHAPE_INVALID');
  const restore = envelope(w, { action: 'restore' });
  delete restore.viaDoorRecordSha256;
  refuses(() => parseEnvelope(bytes(restore)), 'ENVELOPE_SHAPE_INVALID');
  const verify = { ...envelope(w, { action: 'verify' }), resolves: [] };
  refuses(() => parseEnvelope(bytes(verify)), 'ENVELOPE_SHAPE_INVALID');
});

test('a duplicate key inside a signed envelope is refused even though JSON.parse would accept it', t => {
  const w = world(t);
  const text = JSON.stringify(envelope(w)).replace('"version":2', '"version":2,"version":2');
  refuses(() => parseEnvelope(Buffer.from(text)), 'ENVELOPE_JSON_INVALID');
});

test('window: not yet valid, expired and valid', t => {
  const w = world(t);
  const value = parseEnvelope(bytes(envelope(w)));
  checkEnvelopeWindow(value, value.observedAt);
  refuses(() => checkEnvelopeWindow(value, value.observedAt - 1), 'ENVELOPE_EXPIRED');
  refuses(() => checkEnvelopeWindow(value, value.expiresAt), 'ENVELOPE_EXPIRED');
});

test('fixed-purpose SSHSIG: valid, tampered, wrong key, wrong or foreign namespace, malformed', t => {
  const w = world(t);
  const request = sign(envelope(w));
  const pinned = key(signer);
  verifyEnvelopeSignature(request.bytes, request.signature, pinned);
  const tampered = Buffer.from(request.bytes);
  tampered[tampered.length - 2] ^= 1;
  refuses(() => verifyEnvelopeSignature(tampered, request.signature, pinned), 'SIGNATURE_INVALID');
  refuses(
    () => verifyEnvelopeSignature(request.bytes, request.signature, key(doorSigner)),
    'SIGNATURE_INVALID'
  );
  const door = signer.sign(request.bytes, 'release-door@interdomestik.com');
  refuses(() => verifyEnvelopeSignature(request.bytes, door, pinned), 'SIGNATURE_INVALID');
  verifyDoorRecordSignature(request.bytes, door, pinned);
  refuses(
    () => verifyDoorRecordSignature(request.bytes, request.signature, pinned),
    'SIGNATURE_INVALID'
  );
  const other = signer.sign(request.bytes, 'something-else@interdomestik.com');
  refuses(() => verifyEnvelopeSignature(request.bytes, other, pinned), 'SIGNATURE_INVALID');
  refuses(
    () => verifyEnvelopeSignature(request.bytes, Buffer.alloc(0), pinned),
    'SIGNATURE_MISSING_OR_SIZE'
  );
  refuses(
    () => verifyEnvelopeSignature(request.bytes, undefined, pinned),
    'SIGNATURE_MISSING_OR_SIZE'
  );
  refuses(
    () => verifyEnvelopeSignature(request.bytes, Buffer.from('garbage'), pinned),
    'SIGNATURE_SHAPE_INVALID'
  );
  refuses(
    () => verifyEnvelopeSignature(Buffer.alloc(0), request.signature, pinned),
    'SIGNED_BYTES_MISSING_OR_SIZE'
  );
  refuses(
    () => verifyEnvelopeSignature(request.bytes, request.signature, 'ssh-rsa AAAA'),
    'KEY_PIN_MISMATCH'
  );
  refuses(() => verifyEnvelopeSignature(request.bytes, request.signature, ''), 'KEY_PIN_MISMATCH');
});

test('timestamps and counters must be positive safe integers before any comparison', t => {
  const w = world(t);
  const base = envelope(w);
  const bad = (change, code) => {
    const value = structuredClone(base);
    change(value);
    refuses(() => parseEnvelope(bytes(value)), code);
  };
  const window = 'ENVELOPE_WINDOW_INVALID';
  const continuity = 'ENVELOPE_CONTINUITY_INVALID';
  bad(v => (v.expiresAt = [v.observedAt + 1000]), window);
  bad(v => (v.expiresAt = String(v.observedAt + 1000)), window);
  bad(v => (v.expiresAt = null), window);
  bad(v => (v.expiresAt = -1), window);
  bad(v => (v.observedAt = String(v.observedAt)), window);
  bad(v => (v.continuity.exclusiveUntil = String(v.continuity.exclusiveFrom + 1000)), continuity);
  bad(v => (v.continuity.exclusiveUntil = [v.continuity.exclusiveFrom + 1000]), continuity);
  bad(v => (v.continuity.exclusiveUntil = null), continuity);
  bad(v => (v.continuity.exclusiveFrom = String(v.continuity.exclusiveFrom)), continuity);
  bad(v => (v.alias.updatedAt = String(v.alias.updatedAt)), 'ENVELOPE_SHAPE_INVALID');
  bad(v => (v.generation = [1]), 'ENVELOPE_SHAPE_INVALID');
  const unsafe = JSON.stringify(base).replace(
    `"expiresAt":${base.expiresAt}`,
    '"expiresAt":9007199254740992'
  );
  assert.throws(() => parseEnvelope(Buffer.from(unsafe)), /^Error: ENVELOPE_/u);
  parseEnvelope(bytes(base));
});

test('the resolves list is capped so that a recovery envelope always fits its limits', t => {
  const w = world(t);
  const item = n => ({ generation: n, beginSha256: 'a'.repeat(64), authSha256: 'b'.repeat(64) });
  const value = envelope(w);
  value.resolves = Array.from({ length: 33 }, (_, i) => item(i + 1));
  refuses(() => parseEnvelope(bytes(value)), 'ENVELOPE_RESOLVES_INVALID');
  value.resolves = Array.from({ length: 32 }, (_, i) => ({
    ...item(999_999_900 + i),
    manifestSha256: 'c'.repeat(64),
  }));
  assert.ok(bytes(value).length <= 16_384);
  assert.equal(parseEnvelope(bytes(value)).resolves.length, 32);
});
