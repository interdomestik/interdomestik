import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { runDoor } from './release-identity/door.mjs';
import { sha256 } from './release-identity/entry.mjs';
import {
  IDENTITY,
  effectsOf,
  foldOf,
  journalNames,
  runInput,
  signed,
  startRunner,
  world,
} from './release-identity-test-support.mjs';

const alive = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const entry = (w, name) => JSON.parse(readFileSync(join(w.store.journal, name), 'utf8'));
const spent = w => readdirSync(w.store.spent).length;
// A runner that is expected to complete: any timeout or unexpected exit fails the test.
const completes = async (runner, role) => {
  const result = await runner.finish();
  assert.deepEqual(result, { code: 0, signal: null }, `${role}: ${runner.lines.join(' | ')}`);
};
const busy = async runner => {
  const result = await runner.finish();
  assert.deepEqual(result, { code: 3, signal: null }, runner.lines.join(' | '));
  assert.ok(runner.lines.includes('BUSY DOOR_BUSY'));
};

for (const stop of [false, true]) {
  test(`C1 a paused runner keeps the door${stop ? ' while SIGSTOPped' : ''}; a second runner is DOOR_BUSY and writes nothing`, async t => {
    const w = world(t);
    const a = startRunner(w, signed(w), { pauses: ['before-end'], role: 'A' });
    await a.waitFor(/^PAUSED before-end/u);
    assert.equal(effectsOf(w).length, 1);
    if (stop) a.child.kill('SIGSTOP');
    const before = journalNames(w);
    await busy(
      startRunner(w, signed(w, { action: 'fence', fields: { generation: 1 } }), { role: 'B' })
    );
    assert.deepEqual(journalNames(w), before);
    assert.deepEqual(before, ['1.begin']);
    assert.equal(spent(w), 2);
    if (stop) a.child.kill('SIGCONT');
    a.go();
    await completes(a, 'A');
    assert.deepEqual(journalNames(w), ['1.begin', '1.end']);
    assert.equal(foldOf(w).state, 'fenced');
    assert.equal(effectsOf(w).length, 1);
  });
}

for (const point of ['after-acquire', 'after-begin', 'before-end']) {
  test(`C2 SIGKILL of the holder at ${point} frees the door; recovery needs the exact resolves`, async t => {
    const w = world(t);
    const a = startRunner(w, signed(w), { pauses: [point], role: 'A' });
    await a.waitFor(new RegExp(`^PAUSED ${point}`, 'u'));
    await busy(startRunner(w, signed(w), { role: 'probe' }));
    a.child.kill('SIGKILL');
    assert.equal((await a.exited).signal, 'SIGKILL');
    const expected = { 'after-acquire': [], 'after-begin': ['1.begin'], 'before-end': ['1.begin'] }[
      point
    ];
    assert.deepEqual(journalNames(w), expected);
    assert.equal(
      effectsOf(w).filter(n => n.startsWith('effect.A')).length,
      point === 'before-end' ? 1 : 0
    );
    if (expected.length > 0) {
      const wrong = startRunner(w, signed(w, { fields: { resolves: [] } }), { role: 'wrong' });
      assert.equal((await wrong.finish()).code, 2);
      assert.ok(wrong.lines.includes('ERROR RESOLVES_MISMATCH'));
      assert.deepEqual(journalNames(w), expected);
    }
    await completes(startRunner(w, signed(w), { role: 'B' }), 'B');
    assert.deepEqual(
      journalNames(w),
      expected.length > 0 ? ['1.begin', '1.end', '2.begin', '2.end'] : ['1.begin', '1.end']
    );
  });
}

test('C2 recovery after a kill: an exact resolving fence closes the slot once and the journal is exact', async t => {
  const w = world(t);
  const a = startRunner(w, signed(w), { pauses: ['before-end'], role: 'A' });
  await a.waitFor(/^PAUSED before-end/u);
  a.child.kill('SIGKILL');
  await a.exited;
  const b = startRunner(w, signed(w, { action: 'fence' }), { role: 'B', wait: true });
  await completes(b, 'B');
  assert.deepEqual(journalNames(w), ['1.begin', '1.end', '2.begin', '2.end']);
  const end = entry(w, '1.end');
  assert.deepEqual([end.outcome, end.resolvedBy], ['abandoned', 2]);
  assert.deepEqual(entry(w, '2.end').resolved, [
    {
      generation: 1,
      contractResult: null,
      endSha256: sha256(readFileSync(join(w.store.journal, '1.end'))),
    },
  ]);
  assert.deepEqual(foldOf(w).unresolved, []);
  assert.equal(effectsOf(w).length, 2);
});

test('C3/fd-inheritance: a surviving child of a killed holder does not keep the lock', async t => {
  const w = world(t);
  const a = startRunner(w, signed(w), { pauses: ['after-begin'], worker: true, role: 'A' });
  const pid = Number((await a.waitFor(/^WORKER \d+/u)).split(' ')[1]);
  t.after(() => process.kill(pid, 'SIGKILL'));
  await a.waitFor(/^PAUSED after-begin/u);
  a.child.kill('SIGKILL');
  await a.exited;
  assert.ok(alive(pid), 'the sibling worker must outlive the runner');
  const b = startRunner(w, signed(w), { role: 'B', wait: true });
  await completes(b, 'B');
  assert.ok(alive(pid));
  assert.deepEqual(journalNames(w), ['1.begin', '1.end', '2.begin', '2.end']);
});

test('mutation: a worker that inherits the lock descriptor keeps the lock, and the inheritance test sees it', async t => {
  const w = world(t);
  const a = startRunner(w, signed(w), { pauses: ['after-begin'], mutation: 'leak', role: 'A' });
  const pid = Number((await a.waitFor(/^WORKER \d+/u)).split(' ')[1]);
  t.after(() => process.kill(pid, 'SIGKILL'));
  await a.waitFor(/^PAUSED after-begin/u);
  a.child.kill('SIGKILL');
  await a.exited;
  const b = startRunner(w, signed(w), { role: 'B' });
  const result = await b.finish();
  assert.equal(
    result.code,
    3,
    'the leaked descriptor must show up as a lock that survives its owner'
  );
});

test('mutation: a runner without a lock is not refused as busy: the contender commits and the origin is superseded', async t => {
  const w = world(t);
  const a = startRunner(w, signed(w), { pauses: ['before-end'], mutation: 'nolock', role: 'A' });
  await a.waitFor(/^PAUSED before-end/u);
  // With a real lock B would be DOOR_BUSY. Without one it resolves A's open slot and commits.
  const b = startRunner(w, signed(w), { mutation: 'nolock', role: 'B' });
  await completes(b, 'B');
  assert.ok(b.lines.includes('END 2 committed'), b.lines.join(' | '));
  assert.equal(b.lines.includes('BUSY DOOR_BUSY'), false);
  a.go();
  assert.deepEqual(await a.finish(), { code: 2, signal: null }, a.lines.join(' | '));
  assert.ok(a.lines.includes('ERROR SUPERSEDED'), a.lines.join(' | '));
  assert.deepEqual(entry(w, '1.end').outcome, 'abandoned');
});

test('C4 simultaneous contenders: exactly one holder, every other runner is DOOR_BUSY', async t => {
  for (const contenders of [2, 5, 5]) {
    const w = world(t);
    const runners = Array.from({ length: contenders }, () =>
      startRunner(w, signed(w), { pauses: ['after-acquire'], role: 'C' })
    );
    const settled = await Promise.race([
      Promise.all(runners.map(r => r.waitFor(/^PAUSED after-acquire|^BUSY/u))),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('contenders did not settle')), 20_000)
      ),
    ]);
    assert.equal(settled.length, contenders);
    const holders = runners.filter(r => r.lines.some(l => l.startsWith('PAUSED')));
    assert.equal(holders.length, 1, runners.map(r => r.lines.join(',')).join(' | '));
    for (const loser of runners.filter(r => !holders.includes(r))) await busy(loser);
    assert.deepEqual(journalNames(w), []);
    holders[0].go();
    await completes(holders[0], 'holder');
    assert.deepEqual(journalNames(w), ['1.begin', '1.end']);
  }
});

test('C6 a waiting runner stays out until the holder concludes, then both finish in order with an exact journal', async t => {
  const w = world(t);
  const first = signed(w);
  // The next request is signed against the head that exists once the first one has concluded.
  const rehearsal = world(t);
  await runDoor(runInput(rehearsal, first));
  const second = signed(rehearsal, { action: 'verify' });
  assert.equal(second.value.priorHeadSha256, foldOf(rehearsal).headSha256);

  const a = startRunner(w, first, { pauses: ['before-end'], role: 'A' });
  await a.waitFor(/^PAUSED before-end/u);
  const b = startRunner(w, second, { wait: true, role: 'B' });
  await b.waitFor(/^WAITING/u);
  assert.deepEqual(journalNames(w), ['1.begin']);
  assert.equal(
    b.lines.some(line => line.startsWith('ACQUIRED')),
    false
  );
  assert.equal(effectsOf(w).length, 1);
  a.go();
  await completes(a, 'A');
  await completes(b, 'B');
  assert.deepEqual(journalNames(w), ['1.begin', '1.end', '2.begin', '2.end']);
  assert.deepEqual(entry(w, '1.end').outcome, 'committed');
  assert.deepEqual(entry(w, '2.begin').priorHeadSha256, foldOf(rehearsal).headSha256);
  const effects = effectsOf(w);
  assert.equal(effects.length, 2);
  const stamp = name => Number(readFileSync(join(w.effects, name), 'utf8'));
  assert.ok(
    stamp(effects.find(n => n.startsWith('effect.A'))) <=
      stamp(effects.find(n => n.startsWith('effect.B')))
  );
  assert.equal(foldOf(w).state, 'verified');
  assert.equal(IDENTITY.environment, 'scratch');
});

for (const [field, extension] of [
  ['envelopeFile', '.json'],
  ['signatureFile', '.sig'],
]) {
  test(`runner confines ${field} to its run and requires ${extension}`, async t => {
    const w = world(t);
    const other = world(t);
    const request = signed(w);
    for (const file of [join(other.root, 'input' + extension), join(w.root, 'input.txt')]) {
      writeFileSync(file, field === 'envelopeFile' ? request.bytes : request.signature);
      const runner = startRunner(w, request, { [field]: file });
      assert.equal((await runner.finish()).code, 2);
      assert.deepEqual(runner.lines, ['ERROR RELEASE_PATH_REJECTED']);
    }
    assert.deepEqual(journalNames(w), []);
  });
}

test('runner refuses a redirected effect or role before acquiring the door', async t => {
  const w = world(t);
  const other = world(t);
  for (const config of [{ effects: other.root }, { role: '../other' }, { root: other.root }]) {
    const runner = startRunner(w, signed(w), config);
    assert.equal((await runner.finish()).code, 2);
    assert.deepEqual(runner.lines, ['ERROR RELEASE_PATH_REJECTED']);
  }
  assert.deepEqual(effectsOf(other), []);
  assert.deepEqual(journalNames(w), []);
});
