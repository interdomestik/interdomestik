import { reserveAttempt } from '../migration-phase/attempt.mjs';
import { validateClaim } from './claim.mjs';
import { beginEntry, encode, endEntry, sha256 } from './entry.mjs';
import { checkEnvelopeWindow, parseEnvelope } from './envelope.mjs';
import { codeOf, fail } from './errors.mjs';
import { fold } from './fold.mjs';
import { defaultIo, publish, readEntries } from './journal.mjs';
import { acquireDoorLock } from './lock.mjs';
import { refuseReconcile, resolveGenerations } from './reconcile.mjs';
import { verifyEnvelopeSignature } from './sshsig.mjs';
import { MAX_SIGNATURE_BYTES, MAX_SIGNED_BYTES } from './schema.mjs';
import { openStore, peekStoreIdentity } from './store.mjs';
import { parseBytes } from './strict-json.mjs';

const POSITIONS = new Set(['at-expand', 'unestablished']);

// Hosted actions are refused. A door action runs only when the caller supplies an executor, and an
// executor is accepted only for the scratch environment: this module has no hosted effect of its
// own and no provider access.
async function execute(executor, context) {
  try {
    const result = await executor(context);
    if (result?.outcome === 'committed') return { outcome: 'committed' };
    if (result?.outcome === 'refused' || result?.outcome === 'uncertain') {
      const code = codeOf({ message: result.code });
      return { outcome: result.outcome, code, ledgerPosition: result.ledgerPosition };
    }
    return { outcome: 'uncertain', code: 'EXECUTOR_RESULT_INVALID' };
  } catch (error) {
    return { outcome: 'uncertain', code: codeOf(error) };
  }
}

function ledgerPosition(begin, outcome) {
  if (begin.action !== 'contract' || outcome.outcome !== 'refused') return null;
  return POSITIONS.has(outcome.ledgerPosition) ? outcome.ledgerPosition : 'unestablished';
}

function conclusion(begin, outcome, resolved) {
  const committed = outcome.outcome === 'committed';
  return {
    outcome: outcome.outcome,
    code: committed ? null : outcome.code,
    resolved: committed ? resolved : [],
    ledgerPosition: ledgerPosition(begin, outcome),
  };
}

const HOSTED = new Set(['staging', 'production']);

// Classification before authentication. A hosted or `open` request is refused without running the
// signature verifier, so it can neither spend a nonce nor reach the journal. Anything that does not
// parse is left to the authenticated path, which reports authentication failures first.
function refuseBeforeVerification(bytes) {
  let peek;
  try {
    peek = parseBytes(bytes, 'ENVELOPE', MAX_SIGNED_BYTES);
  } catch {
    return;
  }
  if (HOSTED.has(peek.environment)) fail('HOSTED_ACTION_REFUSED');
  return peek;
}

// `open` stays a parseable v2 action (the fold knows it) but it is not executable in this PR.
function refuseUnsupported(envelope, store) {
  if (envelope.environment !== 'scratch' || store.identity.environment !== 'scratch')
    fail('HOSTED_ACTION_REFUSED');
  if (envelope.action === 'open') fail('OPEN_ACTION_REFUSED');
  const { identity } = store;
  if (
    envelope.storeId !== identity.storeId ||
    envelope.door !== identity.door ||
    envelope.environment !== identity.environment
  )
    fail('STORE_IDENTITY_MISMATCH');
}

function snapshot(value, limit) {
  const fits = Buffer.isBuffer(value) && value.length > 0 && value.length <= limit;
  return fits ? Buffer.from(value) : value;
}

export async function runDoor(input) {
  const { root, storeDir, key, executor } = input;
  const { reconcile = refuseReconcile, acquire = acquireDoorLock, hooks = {} } = input;
  const { io = defaultIo, clock = Date.now } = input;
  if (typeof executor !== 'function') fail('HOSTED_ACTION_REFUSED');
  // One private snapshot, taken only after type and size are checked (an oversized buffer is never
  // copied): what is verified, parsed and hashed is this copy, never the caller's buffer, which the
  // caller may reuse while the lock is awaited.
  const envelopeBytes = snapshot(input.envelopeBytes, MAX_SIGNED_BYTES);
  const signature = snapshot(input.signature, MAX_SIGNATURE_BYTES);
  const peek = Buffer.isBuffer(envelopeBytes) ? refuseBeforeVerification(envelopeBytes) : undefined;
  // The store is classified before any verification and before the `open` refusal, for every
  // action; only its bounded identity is read here (its layout is validated after verification).
  if (peekStoreIdentity(root, storeDir).environment !== 'scratch') fail('HOSTED_ACTION_REFUSED');
  if (peek?.action === 'open') fail('OPEN_ACTION_REFUSED');
  verifyEnvelopeSignature(envelopeBytes, signature, key);
  const envelope = parseEnvelope(envelopeBytes);
  const authSha256 = sha256(envelopeBytes);
  checkEnvelopeWindow(envelope, clock());
  const store = openStore(root, storeDir);
  refuseUnsupported(envelope, store);
  reserveAttempt(root, store.spent, envelope.attempt);
  const lock = await acquire(store.lock);
  await hooks.point?.('after-acquire');
  checkEnvelopeWindow(envelope, clock());
  const entries = readEntries(store.journal, io);
  validateClaim(envelope, store, fold(entries), entries);

  const begin = beginEntry(envelope, authSha256);
  const beginBytes = encode(begin);
  const name = `${envelope.generation}`;
  lock.assertAlive();
  if (!publish(store.journal, `${name}.begin`, beginBytes, io)) fail('GENERATION_CLAIMED');
  await hooks.point?.('after-begin');

  lock.assertAlive();
  const resolution =
    envelope.action === 'fence' && envelope.resolves.length > 0
      ? await resolveGenerations({
          directory: store.journal,
          entries,
          envelope,
          io,
          reconcile,
          lock,
        })
      : { resolved: [] };
  await hooks.point?.('before-effect');
  // Checked after every awaited step and immediately before the protected effect.
  lock.assertAlive();
  // A claim can outlive its signed window while reconciliation is in progress.
  let refusalCode = resolution.code;
  if (refusalCode === undefined) {
    try {
      checkEnvelopeWindow(envelope, clock());
    } catch (error) {
      refusalCode = codeOf(error);
    }
  }
  const outcome =
    refusalCode === undefined
      ? await execute(executor, { envelope, generation: envelope.generation })
      : { outcome: 'refused', code: refusalCode };
  lock.assertAlive();
  await hooks.point?.('before-end');
  lock.assertAlive();
  const end = endEntry(begin, sha256(beginBytes), conclusion(begin, outcome, resolution.resolved));
  const endBytes = encode(end);
  if (!publish(store.journal, `${name}.end`, endBytes, io)) fail('SUPERSEDED');
  // A commit is reported only if the journal as now stored holds exactly this generation's begin
  // and end and still folds within its limits.
  const stored = readEntries(store.journal, io);
  const same = (key, bytes) => stored.get(key)?.equals(bytes) === true;
  if (!same(`${name}.begin`, beginBytes) || !same(`${name}.end`, endBytes)) fail('STORE_DIVERGED');
  fold(stored);
  return { generation: envelope.generation, outcome: end.outcome, code: end.code };
}
