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
import { openStore } from './store.mjs';

const POSITIONS = ['at-expand', 'unestablished'];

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
  return POSITIONS.includes(outcome.ledgerPosition) ? outcome.ledgerPosition : 'unestablished';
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

export async function runDoor(input) {
  const { root, storeDir, key, envelopeBytes, signature, executor } = input;
  const { reconcile = refuseReconcile, acquire = acquireDoorLock, hooks = {} } = input;
  const { io = defaultIo, clock = Date.now } = input;
  if (typeof executor !== 'function') fail('HOSTED_ACTION_REFUSED');
  verifyEnvelopeSignature(envelopeBytes, signature, key);
  const envelope = parseEnvelope(envelopeBytes);
  if (envelope.environment !== 'scratch') fail('HOSTED_ACTION_REFUSED');
  checkEnvelopeWindow(envelope, clock());
  const store = openStore(root, storeDir);
  reserveAttempt(root, store.spent, envelope.attempt);
  const lock = await acquire(store.lock);
  await hooks.point?.('after-acquire');
  checkEnvelopeWindow(envelope, clock());
  const entries = readEntries(store.journal, io);
  validateClaim(envelope, store, fold(entries));

  const begin = beginEntry(envelope, sha256(envelopeBytes));
  const beginBytes = encode(begin);
  const name = `${envelope.generation}`;
  lock.assertAlive();
  if (!publish(store.journal, `${name}.begin`, beginBytes, io)) fail('GENERATION_CLAIMED');
  await hooks.point?.('after-begin');

  lock.assertAlive();
  const resolution =
    envelope.action === 'fence' && envelope.resolves.length > 0
      ? await resolveGenerations({ directory: store.journal, entries, envelope, io, reconcile })
      : { resolved: [] };
  lock.assertAlive();
  await hooks.point?.('before-effect');
  // An unconcluded reconciliation stops the fence before any effect: it stays unresolved.
  const outcome =
    resolution.code === undefined
      ? await execute(executor, { envelope, generation: envelope.generation })
      : { outcome: 'refused', code: resolution.code };
  lock.assertAlive();
  await hooks.point?.('before-end');
  const end = endEntry(begin, sha256(beginBytes), conclusion(begin, outcome, resolution.resolved));
  if (!publish(store.journal, `${name}.end`, encode(end), io)) fail('SUPERSEDED');
  return { generation: envelope.generation, outcome: end.outcome, code: end.code };
}
