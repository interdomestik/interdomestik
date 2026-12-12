import assert from 'node:assert/strict';
import nodeFs, { chmodSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runDoor } from './release-identity/door.mjs';
import {
  doorSigner,
  envelope,
  foldOf,
  hex,
  journalNames,
  runInput,
  sign,
  signed,
  signer,
  step,
  world,
} from './release-identity-test-support.mjs';

const refuses = (promise, code) => assert.rejects(promise, error => error.message === code, code);
const ACTIONS = ['fence', 'contract', 'verify', 'restore', 'open'];
const spent = w => readdirSync(w.store.spent);
const nodeIo = () => ({ ...nodeFs });
const fsyncReal = fd => nodeFs.fsyncSync(fd);
const run = (w, request, extra) => runDoor(runInput(w, request, extra));

test('every hosted action is refused: no executor means no journal entry and no spent nonce', async t => {
  const w = world(t);
  for (const action of ACTIONS) {
    const request = signed(w, { action });
    const input = runInput(w, request);
    delete input.executor;
    await refuses(runDoor(input), 'HOSTED_ACTION_REFUSED');
    await refuses(runDoor({ ...input, executor: 'not a function' }), 'HOSTED_ACTION_REFUSED');
  }
  assert.deepEqual(journalNames(w), []);
  assert.deepEqual(spent(w), []);
});

test('an executor is accepted for the scratch environment only', async t => {
  for (const environment of ['staging', 'production']) {
    const w = world(t, { storeId: 'store-hosted-1', door: 'door.hosted.test', environment });
    let calls = 0;
    const request = sign({
      ...envelope(w),
      environment,
      storeId: 'store-hosted-1',
      door: 'door.hosted.test',
    });
    await refuses(
      run(w, request, {
        executor: () => {
          calls += 1;
          return Promise.resolve({ outcome: 'committed' });
        },
      }),
      'HOSTED_ACTION_REFUSED'
    );
    assert.equal(calls, 0);
    assert.deepEqual(journalNames(w), []);
    assert.deepEqual(spent(w), []);
  }
});

test('authentication: missing, empty, unsigned, forged, tampered and foreign-purpose requests are refused first', async t => {
  const w = world(t);
  const good = signed(w);
  const cases = [
    [{ ...good, bytes: undefined }, 'SIGNED_BYTES_MISSING_OR_SIZE'],
    [{ ...good, bytes: Buffer.alloc(0) }, 'SIGNED_BYTES_MISSING_OR_SIZE'],
    [{ ...good, signature: undefined }, 'SIGNATURE_MISSING_OR_SIZE'],
    [{ ...good, signature: Buffer.alloc(0) }, 'SIGNATURE_MISSING_OR_SIZE'],
    [{ ...good, signature: Buffer.from('unsigned') }, 'SIGNATURE_SHAPE_INVALID'],
    [{ ...good, signature: doorSigner.sign(good.bytes) }, 'SIGNATURE_INVALID'],
    [
      { ...good, signature: signer.sign(good.bytes, 'release-door@interdomestik.com') },
      'SIGNATURE_INVALID',
    ],
    [
      { ...good, bytes: Buffer.from(good.bytes.toString().replace('scratch', 'scratcH')) },
      'SIGNATURE_INVALID',
    ],
  ];
  for (const [request, code] of cases) await refuses(run(w, request), code);
  const brace = Buffer.from('{');
  await refuses(run(w, { bytes: brace, signature: signer.sign(brace) }), 'ENVELOPE_JSON_INVALID');
  const v1 = sign({ version: 1, environment: 'scratch', attempt: hex('a') });
  await refuses(run(w, v1), 'ENVELOPE_SHAPE_INVALID');
  const expired = sign({
    ...envelope(w),
    observedAt: Date.now() - 3_600_000,
    expiresAt: Date.now() - 3_000_000,
    alias: { uid: 'alias_scratch', updatedAt: 5, deploymentId: 'dpl_scratch' },
  });
  await refuses(run(w, expired), 'ENVELOPE_EXPIRED');
  assert.deepEqual(journalNames(w), []);
  assert.deepEqual(spent(w), []);
});

test('the store must exist, be owner-only and carry a valid identity', async t => {
  const w = world(t);
  const request = signed(w);
  await refuses(run(w, request, { storeDir: join(w.root, 'missing') }), 'STORE_REJECTED');
  const identity = join(w.storeDir, 'identity.json');
  const good = readFileSync(identity);
  const text = good.toString();
  const identities = [
    ['', 'STORE_IDENTITY_MISSING_OR_SIZE'],
    ['{', 'STORE_IDENTITY_JSON_INVALID'],
    ['[]', 'STORE_IDENTITY_SHAPE_INVALID'],
    [text.replace('"version":1', '"version":2'), 'STORE_IDENTITY_INVALID'],
    [text.replaceAll('}', ',"extra":1}'), 'STORE_IDENTITY_INVALID'],
  ];
  for (const [body, code] of identities) {
    writeFileSync(identity, body);
    await refuses(run(w, request), code);
  }
  writeFileSync(identity, good);
  chmodSync(w.store.journal, 0o755);
  await refuses(run(w, request), 'JOURNAL_DIRECTORY_REJECTED');
  chmodSync(w.store.journal, 0o700);
  rmSync(identity);
  await refuses(run(w, request), 'STORE_IDENTITY_MISSING_OR_SIZE');
});

test('spent nonce: a replay is refused, and the nonce is spent even when the claim is refused', async t => {
  const w = world(t);
  const request = signed(w);
  const result = await run(w, request);
  assert.equal(result.outcome, 'committed');
  await refuses(run(w, request), 'RECEIPT_REPLAYED');
  const stale = signed(w, { action: 'verify', fields: { generation: 9 } });
  await refuses(run(w, stale), 'STALE_GENERATION');
  await refuses(run(w, stale), 'RECEIPT_REPLAYED');
  assert.equal(spent(w).length, 2);
  assert.equal(foldOf(w).generation, 1);
});

test('a busy door writes nothing to the journal but the nonce stays spent', async t => {
  const w = world(t);
  const request = signed(w);
  const busy = () => Promise.reject(new Error('DOOR_BUSY'));
  await refuses(run(w, request, { acquire: busy }), 'DOOR_BUSY');
  assert.deepEqual(journalNames(w), []);
  assert.equal(spent(w).length, 1);
  await refuses(run(w, request), 'RECEIPT_REPLAYED');
});

test('a failed claim stops every later effect', async t => {
  const failing = (name, error) => ({
    ...nodeIo(),
    [name]: () => {
      throw error;
    },
  });
  for (const [io, code] of [
    [
      failing('linkSync', Object.assign(new Error('EPERM'), { code: 'EPERM' })),
      'JOURNAL_WRITE_FAILED',
    ],
    [failing('writeSync', new Error('ENOSPC')), 'JOURNAL_WRITE_FAILED'],
  ]) {
    const w = world(t);
    let effects = 0;
    await refuses(
      run(w, signed(w), {
        io,
        executor: () => {
          effects += 1;
          return Promise.resolve({ outcome: 'committed' });
        },
      }),
      code
    );
    assert.equal(effects, 0);
    assert.deepEqual(journalNames(w), []);
  }
  const w = world(t);
  let syncs = 0;
  let effects = 0;
  const io = {
    ...nodeIo(),
    fsyncSync: fd => {
      syncs += 1;
      if (syncs === 2) throw new Error('EIO');
      return fsyncReal(fd);
    },
  };
  await refuses(
    run(w, signed(w), {
      io,
      executor: () => {
        effects += 1;
        return Promise.resolve({ outcome: 'committed' });
      },
    }),
    'JOURNAL_SYNC_FAILED'
  );
  assert.equal(effects, 0);
});

test('expiry after the claim records a refusal without dispatching the executor', async t => {
  const w = world(t);
  const request = signed(w);
  let now = request.value.observedAt;
  const executor = t.mock.fn(() => ({ outcome: 'committed' }));
  const result = await run(w, request, {
    clock: () => now,
    hooks: {
      point: name => {
        if (name === 'before-effect') now = request.value.expiresAt + 1;
      },
    },
    executor,
  });
  assert.equal(executor.mock.callCount(), 0);
  assert.deepEqual(result, { generation: 1, outcome: 'refused', code: 'ENVELOPE_EXPIRED' });
  assert.deepEqual(journalNames(w), ['1.begin', '1.end']);
  const end = JSON.parse(readFileSync(join(w.store.journal, '1.end'), 'utf8'));
  assert.deepEqual([end.outcome, end.code], ['refused', 'ENVELOPE_EXPIRED']);
});

test('a lost lock stops the runner before the effect and before the conclusion', async t => {
  const w = world(t);
  let checks = 0;
  let effects = 0;
  const acquire = () =>
    Promise.resolve({
      assertAlive() {
        checks += 1;
        if (checks === 3) throw new Error('DOOR_LOCK_LOST');
      },
    });
  const executor = () => {
    effects += 1;
    return Promise.resolve({ outcome: 'committed' });
  };
  await refuses(run(w, signed(w), { acquire, executor }), 'DOOR_LOCK_LOST');
  assert.equal(effects, 0);
  assert.deepEqual(journalNames(w), ['1.begin']);
  assert.deepEqual(
    foldOf(w).unresolved.map(u => u.generation),
    [1]
  );
});

test('a conclusion written by someone else supersedes the runner and is never overwritten', async t => {
  const w = world(t);
  const hooks = {
    point: name => {
      if (name === 'before-end') writeFileSync(join(w.store.journal, '1.end'), 'other');
    },
  };
  await refuses(run(w, signed(w), { hooks }), 'SUPERSEDED');
  assert.equal(readFileSync(join(w.store.journal, '1.end'), 'utf8'), 'other');
});

test('an executor failure is recorded as uncertain and an invalid result is never a success', async t => {
  const w = world(t);
  const thrown = await run(w, signed(w), {
    executor: () => Promise.reject(new Error('PROVIDER_TIMEOUT')),
  });
  assert.deepEqual([thrown.outcome, thrown.code], ['uncertain', 'PROVIDER_TIMEOUT']);
  assert.equal(foldOf(w).unresolved.length, 1);
  await step(w, 'fence', {
    outcome: undefined,
    executor: () => Promise.resolve('ok'),
    reconcile: undefined,
  });
  const invalid = foldOf(w);
  assert.equal(invalid.state, 'closed');
  assert.equal(invalid.unresolved.length, 2);
});

test('the module has no provider, network or environment access and states its contract', () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), 'release-identity');
  for (const name of readdirSync(dir).filter(file => file.endsWith('.mjs'))) {
    const source = readFileSync(join(dir, name), 'utf8');
    assert.doesNotMatch(
      source,
      /\bfetch\(|node:https?|node:net|node:dns|vercel|process\.env|XMLHttpRequest/iu,
      name
    );
  }
  const contract = readFileSync(join(dir, 'MODULE.md'), 'utf8');
  for (const phrase of ['single-host', 'never unlinked', 'Network filesystems', 'hosted']) {
    assert.match(contract, new RegExp(phrase.replace(' ', String.raw`\s+`), 'iu'), phrase);
  }
});
