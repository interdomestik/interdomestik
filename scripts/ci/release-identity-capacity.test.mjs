import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { validateClaim } from './release-identity/claim.mjs';
import { beginEntry, encode, endEntry, sha256 } from './release-identity/entry.mjs';
import { GENESIS, MAX_JOURNAL_ENTRIES, MAX_UNRESOLVED } from './release-identity/schema.mjs';
import { buildEnvelope } from './release-identity-test-envelope.mjs';
import {
  crashAt,
  foldOf,
  IDENTITY,
  journalNames,
  step,
  world,
} from './release-identity-test-support.mjs';

// Seed a real chain in linear time. The last 31 generations are an uncertain ordinary fence
// followed by 30 refused resolvers. Every generation has a conclusion, including those 31.
function seedJournal(w) {
  const state = { generation: 0, headSha256: GENESIS, state: 'closed', unresolved: [] };
  const pairs = 4092 / 2;
  for (let generation = 1; generation <= pairs; generation += 1) {
    const request = buildEnvelope(state);
    const begin = beginEntry(request, sha256(JSON.stringify(request)));
    const beginBytes = encode(begin);
    const beginSha256 = sha256(beginBytes);
    const pending = generation > pairs - 31;
    const outcome = state.unresolved.length ? 'refused' : 'uncertain';
    const end = endEntry(
      begin,
      beginSha256,
      pending ? { outcome, code: 'TEST_FAILURE' } : { outcome: 'committed' }
    );
    const endBytes = encode(end);
    writeFileSync(join(w.store.journal, `${generation}.begin`), beginBytes, { flag: 'wx' });
    writeFileSync(join(w.store.journal, `${generation}.end`), endBytes, { flag: 'wx' });
    const head = sha256(`${state.headSha256}:${beginSha256}`);
    state.headSha256 = sha256(`${head}:${sha256(endBytes)}`);
    state.generation = generation;
    state.state = pending ? 'closed' : 'fenced';
    if (pending) state.unresolved.push({ generation, beginSha256, authSha256: begin.authSha256 });
  }
}

for (const failure of ['refusal', 'interruption']) {
  test(`retry after ${failure} over 31 generations commits at exactly 4096 entries`, async t => {
    const w = world(t);
    seedJournal(w);
    const original = foldOf(w).unresolved;
    assert.equal(original.length, 31);
    assert.equal(journalNames(w).length, 4092);
    if (failure === 'refusal') {
      const outcome = { outcome: 'refused', code: 'TEST_FAILURE' };
      assert.equal((await step(w, 'fence', { outcome })).outcome, 'refused');
    } else {
      await assert.rejects(step(w, 'fence', crashAt('after-begin')), /SIMULATED_CRASH/u);
    }
    const pending = foldOf(w);
    assert.equal(pending.unresolved.length, MAX_UNRESOLVED);
    assert.deepEqual(pending.unresolved.slice(0, -1), original);
    assert.equal(pending.unresolved.at(-1).generation, pending.generation);
    assert.equal(journalNames(w).length, failure === 'refusal' ? 4094 : 4093);
    assert.equal((await step(w, 'fence')).outcome, 'committed');
    assert.equal(journalNames(w).length, MAX_JOURNAL_ENTRIES);
    const final = foldOf(w);
    assert.deepEqual(final.unresolved, []);
    assert.equal(final.state, 'fenced');
  });
}

// Model the writes independently of admission. Each older .end moves one unit from missing
// to stored. A refusal during reconciliation can stop at any prefix, as can an interruption.
function* outcomes(size, count, missing) {
  const tracked = count < 32 ? 1 : 0;
  let stored = size + 1; // .begin
  for (let left = missing; left >= 0; left -= 1) {
    yield { size: stored, count: count + tracked, missing: left + tracked }; // interrupted
    yield { size: stored + 1, count: count + tracked, missing: left }; // uncertain or refused resolver
    if (left === 0) yield { size: stored + 1, count: 0, missing: 0 }; // commit or ordinary refusal
    stored += 1;
  }
}

function withinLimits({ size, count, missing }) {
  return count <= 32 && size + missing <= 4096;
}

function concludable(state) {
  if (!withinLimits(state)) return false;
  if (state.count === 0) return true;
  // Check every prefix of the funded retry, including its commit. It spends the one pair
  // reserved for it. There is no promise of another pair after a second failure.
  return [...outcomes(state.size, state.count, state.missing)].every(withinLimits);
}

// The folded set and the snapshot's name lookups are the only inputs to capacity. Represent
// equivalent subsets by their missing count, varying whether the latest resolver has an end.
function modelClaim(count, priorCount) {
  const generation = priorCount === count ? count + 1 : count;
  const unresolved = Array.from({ length: count }, (_, i) => ({
    generation: i + 1,
    beginSha256: sha256(`begin-${i}`),
    authSha256: sha256(`auth-${i}`),
  }));
  const folded = {
    ...IDENTITY,
    state: 'closed',
    headSha256: GENESIS,
    generation,
    unresolved,
    fenceIds: new Set(),
  };
  const request = buildEnvelope(folded);
  const latest = `${generation}.begin`;
  const records = new Map();
  if (priorCount !== null) {
    const prior = buildEnvelope({
      ...folded,
      generation: generation - 1,
      unresolved: unresolved.slice(0, priorCount),
    });
    records.set(latest, encode(beginEntry(prior, sha256('resolver'))));
  }
  return (size, missing, newestMissing) => {
    const ended = newestMissing ? unresolved.slice(0, count - missing) : unresolved.slice(missing);
    const names = new Map(records);
    for (const item of ended) names.set(`${item.generation}.end`, Buffer.alloc(0));
    const entries = { size, has: name => names.has(name), get: name => names.get(name) };
    try {
      validateClaim(request, { identity: IDENTITY }, folded, entries);
      return true;
    } catch (error) {
      assert.equal(error.message, 'JOURNAL_TOO_LARGE');
      return false;
    }
  };
}

test('capacity admits exactly the ordinary claims and fresh recoveries that fund every outcome', () => {
  for (let count = 0; count <= 32; count += 1) {
    const fresh = modelClaim(count, count === 1 ? 0 : null);
    for (let missing = 0; missing <= count; missing += 1) {
      for (let size = 4096 - 8; size <= 4096; size += 1) {
        const safe = [...outcomes(size, count, missing)].every(concludable);
        const reserve = count > 0 || 4096 - size - 2 >= 5;
        assert.equal(fresh(size, missing, false), safe && reserve, `${size}/${count}/${missing}`);
      }
    }
  }
});

test('a funded retry fits exactly when it can conclude the full set, including its predecessor', () => {
  for (let count = 2; count <= 32; count += 1) {
    // A failed resolver joins the set below 32. At 32 it may instead have named all 32.
    for (const prior of count === 32 ? [31, 32] : [count - 1]) {
      const retry = modelClaim(count, prior);
      for (let missing = 0; missing <= count; missing += 1) {
        for (let size = 4096 - 8; size <= 4096; size += 1) {
          const fits = concludable({ size, count, missing });
          const reason = `${size}/${count}/${missing} after resolving ${prior}`;
          assert.equal(retry(size, missing, true), fits, reason);
          assert.equal(retry(size, missing, false), fits, reason);
        }
      }
    }
  }
});
