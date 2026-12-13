import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestSigner } from './migration-phase-test-key.mjs';
import { runDoor } from './release-identity/door.mjs';
import { fold } from './release-identity/fold.mjs';
import { readEntries } from './release-identity/journal.mjs';
import { initStore, openStore } from './release-identity/store.mjs';
import { startRunner as startChild } from './release-identity-test-child.mjs';
import { IDENTITY, buildEnvelope } from './release-identity-test-envelope.mjs';

export { IDENTITY };
export { hex } from './release-identity-test-envelope.mjs';
export { effectsOf } from './release-identity-test-child.mjs';

// Scratch-only fixtures: an ephemeral in-memory signing key, a throwaway store, no provider.
export const signer = makeTestSigner();
export const doorSigner = makeTestSigner();

export function world(t, identity = IDENTITY) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'release-identity-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const storeDir = initStore(root, join(root, 'store'), identity);
  return { root, storeDir, store: openStore(root, storeDir), effects: root };
}

export const foldOf = w => fold(readEntries(w.store.journal));
export const journalNames = w =>
  readdirSync(w.store.journal)
    .filter(n => !n.startsWith('.tmp.'))
    .sort();

export const envelope = (w, over) => buildEnvelope(foldOf(w), over);

// Signed request: the exact bytes the runner authenticates.
export function sign(value, namespace) {
  const bytes = Buffer.from(JSON.stringify(value));
  return { bytes, signature: signer.sign(bytes, namespace), value };
}
export const signed = (w, over) => sign(envelope(w, over));

export function runInput(w, request, extra = {}) {
  return {
    root: w.root,
    storeDir: w.storeDir,
    key: signer.key.trim().split(' ').slice(0, 2).join(' '),
    envelopeBytes: request.bytes,
    signature: request.signature,
    executor: () => Promise.resolve({ outcome: 'committed' }),
    acquire: () => Promise.resolve({ assertAlive() {} }),
    ...extra,
  };
}

export const startRunner = (w, request, config = {}) =>
  startChild(w, request, { key: runInput(w, request).key, ...config });

// One in-process invocation with a scratch executor and a stand-in lock (the real lock is held for
// the life of a process, so it is exercised only through child processes).
export async function step(
  w,
  action,
  { outcome = { outcome: 'committed' }, fields, ...extra } = {}
) {
  const request = signed(w, { action, fields });
  return runDoor(runInput(w, request, { executor: () => Promise.resolve(outcome), ...extra }));
}
export const crashAt = point => ({
  hooks: {
    point: name => {
      if (name === point) throw new Error('SIMULATED_CRASH');
    },
  },
});
