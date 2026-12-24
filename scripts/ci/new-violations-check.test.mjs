import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  BLOCKING,
  InputError,
  checkedReport,
  parseArgs,
  refused,
  render,
  run,
} from './new-violations-check.mjs';
import { MUTATION_CHECKS, beyond } from './new-violations-mutation.mjs';

const BASE = 'a'.repeat(40);
const HEAD = 'b'.repeat(40);
const ALL = [...BLOCKING, ...MUTATION_CHECKS, 'CHK-26'];
const clean = () => ({
  new: [],
  fixed: [],
  tamper: [],
  units: { file: 3 },
  digest: 'c'.repeat(64),
});
const reportOf = ({ base, head }, checks = {}) => ({
  status: 'ok',
  errors: [],
  bootstrap: false,
  base,
  head,
  checks: Object.fromEntries(
    ALL.map(id => [id, { ...clean(), findingCount: checks[id]?.found?.length ?? 0, ...checks[id] }])
  ),
  findings: Object.fromEntries(
    ALL.map(id => [id, (checks[id]?.found ?? []).map(item => ({ id: item, message: 'why' }))])
  ),
});

// A scanner double: `at` overrides checks of the `base` or the `head` run.
const runWith = (t, at) => {
  const scanner = (_kind, revisions) => {
    const name = revisions.head === BASE ? 'base' : 'head';
    return Promise.resolve(JSON.stringify(reportOf(revisions, at[name])));
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'new-violations-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return run(['--base', BASE, '--head', HEAD, '--report-dir', dir], scanner, noRoutes);
};
const noRoutes = () => ({ routes: [], exists: () => false });
const of = (results, id) => results.find(result => result.id === id);

test('blocks exactly the two mutation checks and the three CHK-15 checks', async t => {
  const results = await runWith(t, {});
  assert.deepEqual(
    results.map(result => result.id),
    ['CHK-04', 'CHK-05', 'CHK-15a', 'CHK-15b', 'CHK-15c']
  );
  assert.equal(refused(results), false);
});

for (const id of [...MUTATION_CHECKS, ...BLOCKING]) {
  test(`${id}: an old finding outside the baseline passes, a new one is refused`, async t => {
    const old = { [id]: { found: ['old'] } };
    const same = await runWith(t, { base: old, head: old });
    assert.equal(refused(same), false);
    const more = await runWith(t, { base: old, head: { [id]: { found: ['old', 'added'] } } });
    // A mutation finding is compared together with its problem.
    const added = MUTATION_CHECKS.includes(id) ? 'added (why)' : 'added';
    assert.deepEqual(of(more, id).introduced, [added]);
    assert.equal(refused(more), true);
    assert.ok(render(more).includes(`::error::${id} new: ${added}`));
  });
}

test('a second occurrence of an old finding is a new finding', async t => {
  const results = await runWith(t, {
    base: { 'CHK-15c': { found: ['x'] } },
    head: { 'CHK-15c': { found: ['x', 'x'] } },
  });
  assert.deepEqual(of(results, 'CHK-15c').introduced, ['x']);
});

test('an exception row of the head does not hide a new finding', async t => {
  // The scanner then reports nothing as new and no tampering; the finding itself is still there.
  const results = await runWith(t, { head: { 'CHK-15c': { found: ['x'], new: [], tamper: [] } } });
  assert.deepEqual(of(results, 'CHK-15c').introduced, ['x']);
});

test('CHK-15a counts one edge of a file once', async t => {
  const results = await runWith(t, {
    base: { 'CHK-15a': { found: ['x'] } },
    head: { 'CHK-15a': { found: ['x', 'x'] } },
  });
  assert.equal(refused(results), false);
});

test('a repaired finding must leave the baseline in the same change', async t => {
  const results = await runWith(t, { head: { 'CHK-15b': { fixed: ['gone'] } } });
  assert.deepEqual(of(results, 'CHK-15b').stale, ['gone']);
  assert.equal(refused(results), true);
});

test('a line added to a baseline is refused, one that the base already carried is not', async t => {
  const item = 'CHK-15c#added:x';
  const known = { 'CHK-15c': { tamper: [item] } };
  assert.equal(refused(await runWith(t, { base: known, head: known })), false);
  const results = await runWith(t, { head: known });
  assert.deepEqual(of(results, 'CHK-15c').tamper, [item]);
  assert.equal(refused(results), true);
});

test('R-10 negative inputs: an incomplete report is an error, never a pass', () => {
  const revisions = { base: BASE, head: HEAD };
  const broken = change => {
    const report = reportOf(revisions);
    change(report);
    return JSON.stringify(report);
  };
  const cases = {
    missing: '',
    unparseable: '{',
    null: 'null',
    'valid but empty': '{}',
    'scanner error': broken(r => Object.assign(r, { status: 'error', errors: ['x'] })),
    'other head': broken(r => Object.assign(r, { head: BASE })),
    bootstrap: broken(r => Object.assign(r, { bootstrap: true })),
    'check absent': broken(r => delete r.checks['CHK-15c']),
    'no digest': broken(r => Object.assign(r.checks['CHK-15c'], { digest: null })),
    'nothing examined': broken(r => Object.assign(r.checks['CHK-15c'], { units: {} })),
    'fewer findings than counted': broken(r => {
      r.checks['CHK-15c'].findingCount = 2;
      r.findings['CHK-15c'] = [{ id: 'x' }];
    }),
    'no finding count': broken(r => delete r.checks['CHK-15c'].findingCount),
    'no finding list': broken(r => delete r.findings['CHK-15c']),
  };
  for (const [label, text] of Object.entries(cases))
    assert.throws(() => checkedReport(text, revisions), InputError, label);
  assert.ok(
    checkedReport(
      broken(() => {}),
      revisions,
      ['CHK-15c']
    )
  );
});

test('a count that is missing, zero or not a finite number examined nothing', () => {
  const revisions = { base: BASE, head: HEAD };
  const withUnits = units => {
    const report = reportOf(revisions);
    report.checks['CHK-15b'].units = units;
    return JSON.stringify(report);
  };
  for (const units of [
    undefined,
    null,
    0,
    Number.NaN,
    {},
    { file: 0 },
    { file: null },
    { file: '3' },
  ])
    assert.throws(() => checkedReport(withUnits(units), revisions), /examined nothing/u);
  assert.throws(() => checkedReport(withUnits({ file: 3, edge: null }), revisions), InputError);
  for (const units of [3, { file: 3, edge: 0 }])
    assert.ok(checkedReport(withUnits(units), revisions));
});

test('arguments: full shas are required and unknown options are refused', () => {
  for (const argv of [
    [],
    ['--base', BASE],
    ['--base', 'main', '--head', HEAD],
    ['--base', BASE, '--head', ''],
    ['--base', BASE, '--head', HEAD, '--allow', 'x'],
  ])
    assert.throws(() => parseArgs(argv), InputError);
});

test('the command exits 2 on input errors and when a scanner cannot complete', t => {
  const cli = fileURLToPath(new URL('./new-violations-check.mjs', import.meta.url));
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'new-violations-cli-'));
  t.after(() => fs.rmSync(empty, { recursive: true, force: true }));
  for (const args of [[], ['--base', BASE, '--head', HEAD, '--repo', empty]]) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /::error::new-violations: /u);
  }
});

test('beyond is a multiset difference', () => {
  assert.deepEqual(beyond(['a', 'a', 'b'], ['a']), ['a', 'b']);
  assert.deepEqual(beyond([], ['a']), []);
});
