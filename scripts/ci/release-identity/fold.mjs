import { canonical } from './strict-json.mjs';
import { check, GENESIS, MAX_UNRESOLVED } from './schema.mjs';
import { readEntry, sha256 } from './entry.mjs';

const diverged = condition => check(condition, 'STORE_DIVERGED');
const same = (a, b) => canonical(a) === canonical(b);
const chain = (head, entryHash) => sha256(`${head}:${entryHash}`);

export function allowed(action, state, phase) {
  if (action === 'fence') return true;
  if (action === 'contract') return state === 'fenced' && phase !== 'contracted';
  if (action === 'verify') return state === 'fenced';
  // A contracted target awaits its verification; restore (rollback) is not available until the
  // qualified rollback path exists, so it cannot clear that target.
  if (action === 'restore') return state === 'fenced' && phase !== 'contracted';
  return action === 'open' && state === 'verified';
}

function checkContractTarget(begin, current) {
  if (begin.action === 'verify' && current.phase === 'contracted')
    diverged(same(begin.target, current.target));
}

function load(entries) {
  const begins = new Map();
  const ends = new Map();
  for (const [name, bytes] of entries) {
    const { entry, sha256: hash } = readEntry(name, bytes);
    (entry.kind === 'begin' ? begins : ends).set(entry.generation, { entry, hash });
  }
  const last = Math.max(0, ...begins.keys());
  for (let generation = 1; generation <= last; generation += 1) diverged(begins.has(generation));
  for (const [generation, end] of ends) {
    diverged(begins.has(generation) && end.entry.beginSha256 === begins.get(generation).hash);
  }
  return { begins, ends, last };
}

const item = ({ entry, hash }) => ({
  generation: entry.generation,
  beginSha256: hash,
  authSha256: entry.authSha256,
  ...(entry.manifestSha256 === null ? {} : { manifestSha256: entry.manifestSha256 }),
});

// The deterministic fold: the state is a pure function of the journal entries. Entries are read in
// canonical order (generation, begin before end). The head chains begins and self-written ends; a
// resolver's end of an earlier generation is derived bookkeeping and is not part of the head, so
// the head an operator signed at generation N stays valid while a resolver closes older slots.
export function fold(entries) {
  const { begins, ends, last } = load(entries);
  const open = new Map();
  const fenceIds = new Set();
  const out = {
    state: 'closed',
    phase: null,
    fenceId: null,
    head: GENESIS,
    identity: null,
    target: null,
  };
  const sameSet = (resolves, current) =>
    canonical([...resolves].sort((a, b) => a.generation - b.generation)) ===
    canonical([...current.values()].sort((a, b) => a.generation - b.generation));

  for (let generation = 1; generation <= last; generation += 1) {
    const begin = begins.get(generation);
    const b = begin.entry;
    const identity = canonical([b.storeId, b.door, b.environment]);
    out.identity ??= identity;
    diverged(out.identity === identity);
    diverged(b.priorState === out.state && b.priorHeadSha256 === out.head);
    diverged(allowed(b.action, out.state, out.phase));
    // After a contract the next verification must name the contracted release identity.
    checkContractTarget(b, out);
    diverged(sameSet(b.resolves, open));
    if (b.action === 'fence') {
      diverged(!fenceIds.has(b.fenceId));
      fenceIds.add(b.fenceId);
    } else diverged(b.fenceId === out.fenceId);
    out.head = chain(out.head, begin.hash);
    out.state = 'closed';
    if (b.action === 'fence') out.fenceId = b.fenceId;
    // A resolver naming the maximum is never tracked: if it fails or is interrupted, the same
    // generations remain unresolved and still fit one envelope, so a recovery path always exists.
    // Its fence effect only closes the door again and is repeated by the next fence.
    if (b.action !== 'fence' || b.resolves.length < MAX_UNRESOLVED)
      open.set(generation, item(begin));
    applyEnd({ out, open, begins, ends, begin, end: ends.get(generation) });
  }
  const unresolved = [...open.values()].sort((a, c) => a.generation - c.generation);
  const first = begins.get(1)?.entry;
  return {
    storeId: first?.storeId ?? null,
    door: first?.door ?? null,
    environment: first?.environment ?? null,
    state: out.state,
    pending: unresolved.length > 0,
    generation: last,
    headSha256: out.head,
    fenceId: out.fenceId,
    phase: out.phase,
    contractedTarget: out.target,
    unresolved,
    fenceIds,
  };
}

function applyEnd({ out, open, begins, ends, begin, end }) {
  if (!end) return;
  const b = begin.entry;
  const e = end.entry;
  if (e.outcome === 'abandoned') {
    const resolver = begins.get(e.resolvedBy);
    diverged(resolver?.entry.action === 'fence');
    diverged(resolver.entry.resolves.some(r => r.generation === b.generation));
  } else {
    out.head = chain(out.head, end.hash);
  }
  if (e.outcome === 'committed') return commit({ out, open, begins, ends, begin, end: e });
  const unestablished = b.action === 'contract' && e.ledgerPosition === 'unestablished';
  diverged(b.action === 'contract' || e.ledgerPosition === null);
  diverged(b.action !== 'contract' || e.outcome !== 'refused' || e.ledgerPosition !== null);
  const failedResolver = b.action === 'fence' && b.resolves.length > 0 && e.outcome === 'refused';
  if (e.outcome === 'refused' && !unestablished && !failedResolver) open.delete(b.generation);
}

function commit({ out, open, begins, ends, begin, end }) {
  const b = begin.entry;
  open.delete(b.generation);
  diverged(b.action === 'fence' || end.resolved.length === 0);
  if (b.action === 'fence') {
    const gens = list => list.map(r => r.generation).sort((x, y) => x - y);
    diverged(canonical(gens(end.resolved)) === canonical(gens(b.resolves)));
    for (const { generation, contractResult, endSha256 } of end.resolved) {
      const original = begins.get(generation).entry;
      diverged(
        open.has(generation) && (original.action === 'contract') === (contractResult !== null)
      );
      // The resolver is bound to the exact conclusion it closed: removing or replacing that
      // `.end` after the fact diverges the store instead of leaving the head unchanged.
      diverged(ends.get(generation)?.hash === endSha256);
      if (contractResult === 'verified-committed') {
        out.phase = 'contracted';
        out.target = original.target;
      }
      open.delete(generation);
    }
    diverged(open.size === 0);
    out.state = 'fenced';
  } else if (b.action === 'contract') {
    out.state = 'fenced';
    out.phase = 'contracted';
    out.target = b.target;
  } else if (b.action === 'open') out.state = 'open';
  else {
    out.state = 'verified';
    out.phase = null;
    out.target = null;
  }
}
